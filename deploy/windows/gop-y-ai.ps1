# M33-2 (docs/68 mục 9): đồng bộ hộp thư góp ý cho trợ lý AI (luồng G) trên máy Windows của chủ dự án.
# cap-nhat.ps1 gọi tệp này mỗi 15 phút. Việc làm:
#   1. Lấy nhánh hop-thu-gop-y mới nhất (trợ lý AI ghi tệp trả lời vào thư mục tra-loi/).
#   2. Ghi các trả lời vào phiếu trên bản demo (bridge-cli.js nhap), tệp đã ghi thì xóa, tệp lỗi giữ lại kèm ket-qua-nhap.json.
#   3. Xuất lại các phiếu còn mở (bridge-cli.js xuat) rồi đẩy nhánh lên GitHub cho trợ lý đọc.
# Chỉ dùng cho bản demo (dữ liệu giả lập). Máy chủ thật của 368 phải được 368 đồng ý trước khi đưa phiếu, ảnh chụp lên GitHub (PL-17).
# Không sửa tệp này nếu không phải việc triển khai.
$ErrorActionPreference = 'Continue'
$Cfg = 'D:\xaylap368-demo-cau-hinh'; $Repo = 'D:\xaylap368-repo'; $Dir = 'D:\xaylap368-demo'; $Box = 'D:\xaylap368-hop-thu-gop-y'
$Branch = 'hop-thu-gop-y'; $log = "$Cfg\log\gop-y-ai.txt"
$node = 'C:\Program Files\nodejs\node.exe'
$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
function Ghi($m) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $m" | Add-Content $log -Encoding UTF8 }

function TaiKho {
  if (Test-Path "$Box\.git") { return $true }
  $url = git -C $Repo remote get-url origin
  git clone -q --no-checkout $url $Box 2>&1 | Out-Null
  if (-not (Test-Path "$Box\.git")) { Ghi 'Khong tai duoc kho cho hop thu.'; return $false }
  git -C $Box config user.name 'May demo 368'
  git -C $Box config user.email 'may-demo-368@users.noreply.github.com'
  git -C $Box config core.fsync all   # ghi thẳng xuống ổ đĩa, đỡ hỏng khi mất điện
  return $true
}
function KhoTot {
  git -C $Box config --local remote.origin.url 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) { return $false }
  git -C $Box rev-parse -q --verify 'HEAD^{commit}' 2>&1 | Out-Null
  return ($LASTEXITCODE -eq 0)
}
function LayNhanh {
  git checkout -q -f -B $Branch "origin/$Branch" 2>&1 | Out-Null
  git reset -q --hard "origin/$Branch" 2>&1 | Out-Null
  git clean -q -fd 2>&1 | Out-Null
}
# So với mã commit GitHub vừa trả về (dòng "<mã>`trefs/heads/..."); trợ lý đẩy chen giữa hai lệnh thì chấp nhận khi nhánh đọc được bình thường.
function KhopNhanh($dong) {
  $tren = ($dong -split '\s+')[0]
  $may = "$(git -C $Box rev-parse -q --verify 'HEAD^{commit}' 2>$null)".Trim()
  if (-not $may) { return $false }
  if ($may -eq $tren) { return $true }
  git -C $Box merge-base --is-ancestor $may $tren 2>&1 | Out-Null
  if ($LASTEXITCODE -eq 0) { return $false }   # đã tải commit mới nhưng nhánh trong máy còn ở bản cũ
  git -C $Box fetch -q origin 2>&1 | Out-Null
  return ($LASTEXITCODE -eq 0)
}
function CatKhoHong($lyDo) {
  Ghi "Kho hop thu bi hong ($lyDo): cat sang $Box-hong va tai lai."
  Set-Location $Cfg
  Remove-Item "$Box-hong" -Recurse -Force -ErrorAction SilentlyContinue
  Rename-Item $Box "$(Split-Path $Box -Leaf)-hong" -ErrorAction Stop
}

$cli = "$Dir\app\server\dist\feedback\bridge-cli.js"
if (-not (Test-Path $cli)) { return }  # bản demo chưa có M33-2

$lock = "$Cfg\gop-y-ai.lock"
if ((Test-Path $lock) -and (((Get-Date) - (Get-Item $lock).LastWriteTime).TotalMinutes -lt 20)) { return }
Set-Content $lock (Get-Date)
try {
  $S = Get-Content "$Cfg\bi-mat.json" -Raw | ConvertFrom-Json
  $env:DATABASE_URL = "postgresql://postgres:$($S.pg)@localhost:5432/xaylap368"
  $env:UPLOAD_DIR = "$Cfg\uploads"
  $env:NODE_ENV = 'production'

  # 22/12/2026: máy tắt đột ngột (tối 20/12) làm hỏng kho git của hộp thư, mọi lượt sau đều "Day nhanh loi". Kho này chỉ là bản sao
  # (phiếu nằm trong cơ sở dữ liệu, trả lời nằm trên GitHub) nên hỏng thì cất sang thư mục -hong rồi tải lại.
  # Mất mạng thì dừng: không được hiểu nhầm là GitHub chưa có nhánh, cũng không tải lại kho.
  $coNhanh = "$(git ls-remote --heads (git -C $Repo remote get-url origin) $Branch 2>$null)".Trim()
  if ($LASTEXITCODE -ne 0) { Ghi 'Khong noi duoc GitHub, de luot sau.'; return }
  if ((Test-Path "$Box\.git") -and -not (KhoTot)) { CatKhoHong 'khong doc duoc nhanh hien tai' }
  if (-not (TaiKho)) { return }
  Set-Location $Box
  git fetch -q origin 2>&1 | Out-Null
  if ($coNhanh) {
    LayNhanh
    if (-not (KhopNhanh $coNhanh)) {
      CatKhoHong 'khong lay duoc nhanh moi nhat'
      if (-not (TaiKho)) { return }
      Set-Location $Box
      LayNhanh
      if (-not (KhopNhanh $coNhanh)) { Ghi 'Tai lai kho hop thu roi van khong lay duoc nhanh, de luot sau.'; return }
    }
  } else {
    # Lần đầu: nhánh mồ côi, chỉ có tệp hướng dẫn (không mang mã nguồn theo).
    git checkout -q -f --orphan $Branch 2>&1 | Out-Null
    git rm -q -rf . 2>&1 | Out-Null
    git clean -q -fdx
    @(
      '# Hộp thư góp ý cho trợ lý AI (luồng G)',
      '',
      'Máy demo ghi phiếu vào `phieu/<mã>/phieu.json` và `tong-hop.json` mỗi 15 phút.',
      'Trợ lý AI ghi trả lời vào `tra-loi/<tên>.json`; máy demo ghi vào phiếu rồi xóa tệp; lỗi ghi ở `ket-qua-nhap.json`.',
      'Cách làm, quy tắc an toàn: docs/02 mục "Luồng G" và docs/68 mục 9 trên nhánh main.'
    ) | Set-Content 'README.md' -Encoding UTF8
    New-Item -ItemType Directory -Force 'tra-loi' | Out-Null
    Set-Content 'tra-loi\.giu' '' -Encoding UTF8
  }

  $nhap = & $node $cli nhap --thu-muc $Box 2>&1
  if ($nhap) { $nhap | ForEach-Object { Ghi "Nhap: $_" } }
  $xuat = & $node $cli xuat --thu-muc $Box 2>&1
  if ($LASTEXITCODE -ne 0) { Ghi "Xuat loi: $xuat"; return }

  git add -A 2>&1 | Out-Null
  if (-not "$(git status --porcelain)".Trim()) { return }
  git commit -q -m "Hop thu gop y $(Get-Date -Format 'yyyy-MM-dd HH:mm')" 2>&1 | Out-Null
  $day = git push -q origin "HEAD:refs/heads/$Branch" 2>&1
  if ($LASTEXITCODE -ne 0) { Ghi "Day nhanh loi (lan sau lam lai): $day" } else { Ghi "Da dong bo: $xuat" }
} catch {
  Ghi "Loi: $_"
} finally {
  Remove-Item $lock -Force -ErrorAction SilentlyContinue
}

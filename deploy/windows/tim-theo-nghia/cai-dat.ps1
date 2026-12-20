# M28-13c: cài tiến trình mô hình "tìm theo nghĩa" trên máy Windows của chủ dự án — máy này là máy chủ 368 theo quyết định 20/12/2026
# (cài thử từ 07/12/2026). tim-theo-nghia.ps1 chạy tệp này ở cửa sổ ẩn:
#   - máy chưa cài: cài đủ (Python, thư viện, mô hình, card đồ họa nếu có, đo thời gian);
#   - máy đã cài bản cũ hơn $CaiDatBan (tệp .phien-ban-cai): chạy với -NangCap — chỉ làm bước card đồ họa và đo lại.
# Ghi từng bước vào D:\xaylap368-demo-cau-hinh\log\tim-theo-nghia.txt và trạng thái vào tim-theo-nghia-trang-thai.json (để người điều phối đọc).
# Tải về (chỉ nguồn chính thức): Python 3.12 từ python.org nếu máy chưa có; thư viện Python từ PyPI; torch từ download.pytorch.org (bản CPU,
# hoặc bản CUDA cu130/cu129/cu128 khi có card NVIDIA — card RTX 50 cần CUDA 12.8 trở lên); mô hình đã duyệt giấy phép từ huggingface.co
# (docs/32). Không tải gì khác, không gửi tệp của kho hồ sơ ra ngoài.
param([switch]$NangCap)
$ErrorActionPreference = 'Continue'
$CaiDatBan = '5'
$Cfg = 'D:\xaylap368-demo-cau-hinh'; $Base = 'D:\xaylap368-tim-theo-nghia'
$log = "$Cfg\log\tim-theo-nghia.txt"; $state = "$Cfg\log\tim-theo-nghia-trang-thai.json"; $lic = "$Cfg\log\tim-theo-nghia-giay-phep"
$env:PYTHONIOENCODING = 'utf-8'; $env:PYTHONUTF8 = '1'   # in tiếng Việt qua ống dẫn, tránh lỗi 'charmap'
$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
function Ghi($m) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $m" | Add-Content $log -Encoding UTF8 }
function TrangThai($buoc, $them) {
  $o = [ordered]@{ luc = (Get-Date -Format s); buoc = $buoc; phienBanCai = $CaiDatBan }
  try {
    $os = Get-CimInstance Win32_OperatingSystem
    $o.ramTongGb = [math]::Round($os.TotalVisibleMemorySize / 1MB, 1); $o.ramTrongGb = [math]::Round($os.FreePhysicalMemory / 1MB, 1)
    $o.oDTrongGb = [math]::Round((Get-PSDrive D).Free / 1GB, 1)
    $o.cpu = (Get-CimInstance Win32_Processor | Select-Object -First 1).Name
    $o.cardHeThong = ((Get-CimInstance Win32_VideoController | ForEach-Object { "$($_.Name) (driver $($_.DriverVersion))" }) -join '; ')
  } catch {}
  if ($them) { foreach ($k in $them.Keys) { $o[$k] = $them[$k] } }
  $o | ConvertTo-Json | Set-Content $state -Encoding UTF8
}
function TienTrinh { Get-CimInstance Win32_Process -Filter "Name='python.exe' OR Name='pythonw.exe'" | Where-Object { $_.CommandLine -like '*may-nhung.py*' -and $_.CommandLine -notlike '*--do-thoi-gian*' -and $_.CommandLine -notlike '*--kiem-thiet-bi*' } }
# Card NVIDIA: tên, bản driver, bộ nhớ (nvidia-smi đi kèm driver). Không có card hoặc không chạy được thì trả $null.
function ThongTinCard {
  $exe = $null
  $c = Get-Command nvidia-smi -ErrorAction SilentlyContinue
  if ($c) { $exe = $c.Source }
  else {
    # PowerShell 32 bit thấy System32 thành SysWOW64, nên thử cả Sysnative.
    foreach ($p in @("$env:WINDIR\Sysnative\nvidia-smi.exe", "$env:WINDIR\System32\nvidia-smi.exe", "$env:ProgramFiles\NVIDIA Corporation\NVSMI\nvidia-smi.exe", "$env:WINDIR\Sysnative\DriverStore\FileRepository", "$env:WINDIR\System32\DriverStore\FileRepository")) {
      if ($p -like '*FileRepository') { $f = Get-ChildItem $p -Filter nvidia-smi.exe -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1; if ($f) { $exe = $f.FullName; break } }
      elseif (Test-Path $p) { $exe = $p; break }
    }
  }
  if ($exe) {
    try {
      $o = & $exe --query-gpu=name,driver_version,memory.total --format=csv,noheader 2>&1 | Select-Object -First 1
      if ($LASTEXITCODE -eq 0 -and $o) { return "$o".Trim() }
      if ($Script:DaGhiSmi -ne $true) { Ghi "nvidia-smi ($exe) khong chay duoc (ma $LASTEXITCODE): $o"; $Script:DaGhiSmi = $true }
    } catch { if ($Script:DaGhiSmi -ne $true) { Ghi "nvidia-smi ($exe) loi: $_"; $Script:DaGhiSmi = $true } }
  }
  # Không tìm thấy hoặc không chạy được nvidia-smi nhưng Windows vẫn liệt kê card NVIDIA: trả tên card, bước kiểm torch (--kiem-thiet-bi) sẽ quyết định.
  $v = Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | Where-Object { $_.Name -like '*NVIDIA*' } | Select-Object -First 1
  if ($v) { return "$($v.Name) (driver $($v.DriverVersion), theo Windows)" }
  return $null
}
# Cài torch bản CUDA chính thức (thử cu130, cu129, cu128); card chạy được thì giữ, không thì cài lại bản CPU. Trả 'cuda' hoặc 'cpu'.
function CaiTorchTheoCard($vpy) {
  $card = ThongTinCard
  if (-not $card) { Ghi 'Khong thay card NVIDIA (nvidia-smi va Win32_VideoController): giu torch ban CPU.'; return 'cpu' }
  Ghi "Thay card: $card. Cai torch ban CUDA."
  $kiem = & $vpy "$Base\may-nhung.py" --kiem-thiet-bi 2>$null | Select-Object -Last 1
  if ($LASTEXITCODE -eq 0) { Ghi "torch hien tai da dung duoc card: $kiem"; return 'cuda' }
  TienTrinh | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }   # Windows khóa tệp torch đang chạy
  Start-Sleep 3
  foreach ($cu in 'cu130','cu129','cu128') {
    & $vpy -m pip uninstall -y torch 2>&1 | Select-Object -Last 1 | ForEach-Object { Ghi "go torch: $_" }
    & $vpy -m pip install torch --index-url "https://download.pytorch.org/whl/$cu" 2>&1 | Select-Object -Last 2 | ForEach-Object { Ghi "torch $cu`: $_" }
    if ($LASTEXITCODE -ne 0) { Ghi "Khong cai duoc torch $cu."; continue }
    $kiem = & $vpy "$Base\may-nhung.py" --kiem-thiet-bi 2>&1 | Select-Object -Last 1
    if ($LASTEXITCODE -eq 0) { Ghi "torch $cu dung duoc card: $kiem"; return 'cuda' }
    Ghi "torch $cu khong dung duoc card: $kiem"
  }
  Ghi 'Khong dung duoc card: cai lai torch ban CPU.'
  & $vpy -m pip uninstall -y torch 2>&1 | Out-Null
  & $vpy -m pip install torch --index-url https://download.pytorch.org/whl/cpu 2>&1 | Select-Object -Last 1 | ForEach-Object { Ghi "torch cpu: $_" }
  return 'cpu'
}

$lock = "$Base\cai-dat.lock"
New-Item -ItemType Directory -Force $Base, "$Base\tai-ve", "$Base\mo-hinh", $lic | Out-Null
if ((Test-Path $lock) -and (((Get-Date) - (Get-Item $lock).LastWriteTime).TotalMinutes -lt 120)) { exit }
Set-Content $lock (Get-Date)
try {
  if ($NangCap) { Ghi "Nang cap tim theo nghia len ban cai $CaiDatBan (card do hoa, do lai thoi gian)." } else { Ghi 'Bat dau cai tim theo nghia.' }
  TrangThai 'kiem-may' $null
  if ((Get-PSDrive D).Free -lt 8GB) { Ghi 'O D con duoi 8 GB, dung cai.'; TrangThai 'thieu-o-dia' $null; return }
  $vpy = "$Base\venv\Scripts\python.exe"
  $py = $null

  if (-not $NangCap) {
    # 1. Python 3.10–3.12 (torch có sẵn cho các bản này).
    foreach ($v in '3.12','3.11','3.10') { try { $p = & py "-$v" -c 'import sys; print(sys.executable)' 2>$null; if ($LASTEXITCODE -eq 0 -and $p) { $py = "$p".Trim(); break } } catch {} }
    if (-not $py -and (Test-Path 'C:\Program Files\Python312\python.exe')) { $py = 'C:\Program Files\Python312\python.exe' }
    if (-not $py) {
      Ghi 'May chua co Python 3.10-3.12: tai Python 3.12.8 tu python.org.'
      TrangThai 'tai-python' $null
      $exe = "$Base\tai-ve\python-3.12.8-amd64.exe"
      Invoke-WebRequest 'https://www.python.org/ftp/python/3.12.8/python-3.12.8-amd64.exe' -OutFile $exe -UseBasicParsing
      $sig = Get-AuthenticodeSignature $exe
      if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notlike '*Python Software Foundation*') { Ghi "Chu ky tep cai Python khong hop le ($($sig.Status)), dung."; TrangThai 'python-sai-chu-ky' $null; return }
      $p = Start-Process $exe -ArgumentList '/quiet','InstallAllUsers=1','PrependPath=0','Include_test=0','Include_launcher=1','TargetDir="C:\Program Files\Python312"' -Wait -PassThru
      Ghi "Cai Python xong, ma thoat $($p.ExitCode)."
      $py = 'C:\Program Files\Python312\python.exe'
      if (-not (Test-Path $py)) { Ghi 'Khong thay python.exe sau khi cai, dung.'; TrangThai 'cai-python-loi' $null; return }
    }
    Ghi "Dung Python: $py"

    # 2. Môi trường riêng và thư viện (torch bản CPU trước; bước 4 đổi sang bản CUDA nếu có card).
    TrangThai 'cai-thu-vien' @{ python = $py }
    if (-not (Test-Path $vpy)) { & $py -m venv "$Base\venv" 2>&1 | ForEach-Object { Ghi "venv: $_" } }
    & $vpy -m pip install --upgrade pip 2>&1 | Select-Object -Last 1 | ForEach-Object { Ghi "pip: $_" }
    & $vpy -m pip install torch --index-url https://download.pytorch.org/whl/cpu 2>&1 | Select-Object -Last 2 | ForEach-Object { Ghi "torch: $_" }
    & $vpy -m pip install 'sentence-transformers>=3,<6' pillow opencv-python-headless faster-whisper 2>&1 | Select-Object -Last 2 | ForEach-Object { Ghi "thu vien: $_" }
    # PowerShell 5 bỏ dấu ngoặc kép khi chuyển tham số cho chương trình ngoài: mã Python ở đây không được có dấu ngoặc kép.
    & $vpy -c 'import torch, sentence_transformers, cv2, faster_whisper, PIL; print(torch.__version__, sentence_transformers.__version__)' 2>&1 | ForEach-Object { Ghi "kiem thu vien: $_" }
    if ($LASTEXITCODE -ne 0) { TrangThai 'thu-vien-loi' $null; return }

    # 3. Tải mô hình về thư mục riêng; chép giấy phép, thẻ mô hình ra thư mục log để đối chiếu (docs/32).
    TrangThai 'tai-mo-hinh' $null
    $env:HF_HOME = "$Base\mo-hinh"; $env:HF_HUB_DISABLE_TELEMETRY = '1'
    & $vpy -c "from sentence_transformers import SentenceTransformer as S; S('sentence-transformers/clip-ViT-B-32-multilingual-v1'); S('clip-ViT-B-32'); from faster_whisper import WhisperModel as W; W('small', device='cpu', compute_type='int8'); print('da tai')" 2>&1 | Select-Object -Last 3 | ForEach-Object { Ghi "mo hinh: $_" }
    Get-ChildItem "$Base\mo-hinh" -Recurse -Include 'LICENSE*','README.md' -ErrorAction SilentlyContinue | ForEach-Object {
      $ten = ($_.FullName.Substring("$Base\mo-hinh".Length + 1) -replace '[\\/]', '__')
      Copy-Item $_.FullName (Join-Path $lic $ten) -Force
    }
  } else {
    if (-not (Test-Path $vpy)) { Ghi 'Chua co venv: bo dau da cai de lan sau cai lai tu dau.'; Remove-Item "$Base\.da-cai" -Force -ErrorAction SilentlyContinue; return }
    $py = 'venv san co'
  }

  # 4. Card đồ họa NVIDIA (M28-13c): torch bản CUDA chính thức; không dùng được thì giữ CPU.
  TrangThai 'card-do-hoa' @{ python = $py }
  $thietBi = CaiTorchTheoCard $vpy
  & $vpy -m pip show torch sentence-transformers transformers faster-whisper ctranslate2 opencv-python-headless pillow 2>&1 | Where-Object { $_ -match '^(Name|Version|License):' } | Set-Content "$lic\thu-vien-python.txt" -Encoding UTF8

  # 5. Đo thời gian thật (tiến trình chính đã dừng nếu vừa đổi torch; tim-theo-nghia.ps1 bật lại ở lượt sau).
  TrangThai 'do-thoi-gian' $null
  $env:HF_HOME = "$Base\mo-hinh"; $env:HF_HUB_OFFLINE = '1'
  $raDo = & $vpy "$Base\may-nhung.py" --do-thoi-gian 2>&1 | ForEach-Object { "$_" }
  $do = $raDo | Where-Object { $_ -like '{*' } | Select-Object -Last 1
  if (-not $do) { $raDo | Select-Object -Last 3 | ForEach-Object { Ghi "do thoi gian loi: $_" } }
  Ghi "Do thoi gian ($thietBi): $do"
  Set-Content "$Base\.da-cai" (Get-Date -Format s)
  # Ghi bản cài cả khi card không dùng được, để không tải lại torch (vài GB) mỗi 15 phút; muốn thử lại thì xóa tệp này.
  Set-Content "$Base\.phien-ban-cai" $CaiDatBan
  TrangThai 'xong' @{ python = $py; thietBi = $thietBi; card = "$(ThongTinCard)"; doThoiGian = "$do" }
  Ghi "Cai xong tim theo nghia (ban cai $CaiDatBan, thiet bi $thietBi)."
} catch {
  Ghi "Loi khi cai: $_"; TrangThai 'loi' @{ loi = "$_" }
} finally {
  Remove-Item $lock -Force -ErrorAction SilentlyContinue
}

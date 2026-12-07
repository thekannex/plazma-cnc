# Plasma Kontrol — tarayıcı sürümünü (dist-web) FTP'ye yükler.
# Şifre betik çalışınca sorulur, diske yazılmaz.
# Kullanım (herhangi bir klasörden): powershell -ExecutionPolicy Bypass -File D:\robotik\CNC\cnc_control\openbuilds-control\web\yukle.ps1
#
# Bağlantı şifrelidir (FTPS) ve sertifika tam doğrulanır. Hostinger'ın FTP sertifikası alan adına değil
# *.hstgr.io adına olduğundan curl'e adres o ad altında verilir, bağlantı gerçek sunucuya (--connect-to) gider.
# Sunucu şifreli veri bağlantılarını ara ara 426 ile kesiyor: kesilen dosyadan itibaren yeniden bağlanıp devam edilir.
param(
  [string]$Sunucu = '',        # boşsa betik sorar (FTP sunucu adresi)
  [string]$Kullanici = '',     # boşsa betik sorar (FTP kullanıcı adı)
  [string]$SertifikaAdi = '',  # boşsa betik sorar (FTP sertifikasındaki ad, ör. xxx.hstgr.io)
  [string]$Klasor = '',        # FTP kökünden itibaren hedef klasör (boş = kök)
  [int]$Baslangic = 0,         # yarıda kalan yüklemeye bu sıradaki dosyadan devam et
  [switch]$SifresizBaglanti    # şifreli bağlantı hiç çalışmazsa (şifre ağda açık gider)
)
$ErrorActionPreference = 'Stop'
$kaynak = Join-Path (Split-Path $PSScriptRoot -Parent) 'dist-web'
if (-not (Test-Path $kaynak)) { throw "Önce derleyin: node web\build-web.js" }
if (-not (Get-Command curl.exe -ErrorAction SilentlyContinue)) { throw 'curl.exe bulunamadı (Windows 10 ve sonrasında yüklü gelir)' }

if (-not $Sunucu) { $Sunucu = Read-Host 'FTP sunucusu' }
if (-not $Kullanici) { $Kullanici = Read-Host 'FTP kullanıcı adı' }
if (-not $SifresizBaglanti -and -not $SertifikaAdi) { $SertifikaAdi = Read-Host 'Sertifikadaki ad (ör. xxx.hstgr.io)' }
$ad = if ($SifresizBaglanti) { $Sunucu } else { $SertifikaAdi }
$taban = "ftp://$ad/" + $(if ($Klasor) { (($Klasor.Trim('/') -split '/') | ForEach-Object { [Uri]::EscapeDataString($_) }) -join '/' } else { '' })
if (-not $taban.EndsWith('/')) { $taban += '/' }

$guvenli = Read-Host "FTP şifresi ($Kullanici)" -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($guvenli)
try { $sifre = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
function Tirnak($s) { '"' + ($s -replace '\\', '\\' -replace '"', '\"') + '"' }

$dosyalar = @(Get-ChildItem $kaynak -Recurse -File | Sort-Object FullName)
$toplam = $dosyalar.Count
$cfgYol = Join-Path $env:TEMP ('plazma-yukle-' + [Guid]::NewGuid().ToString('N') + '.cfg')

# $bas'tan itibaren yükler; başarıyla biten dosya sayısını döndürür
function Yukle([int]$bas) {
  # Dosya listesi geçici ayar dosyasına (şifre yok); şifre curl'e komut satırından verilir
  $cfg = New-Object System.Text.StringBuilder
  if (-not $SifresizBaglanti) {
    [void]$cfg.AppendLine('ssl-reqd')
    [void]$cfg.AppendLine('connect-to = ' + (Tirnak "${SertifikaAdi}:21:${Sunucu}:21"))
  }
  [void]$cfg.AppendLine('ftp-create-dirs')
  [void]$cfg.AppendLine('silent')
  [void]$cfg.AppendLine('show-error')
  [void]$cfg.AppendLine('fail-early')
  [void]$cfg.AppendLine('write-out = "%{response_code}\n"')
  for ($k = $bas; $k -lt $toplam; $k++) {
    $d = $dosyalar[$k]
    $goreli = $d.FullName.Substring($kaynak.Length + 1).Replace('\', '/')
    $url = $taban + ((($goreli -split '/') | ForEach-Object { [Uri]::EscapeDataString($_) }) -join '/')
    [void]$cfg.AppendLine('upload-file = ' + (Tirnak ($d.FullName.Replace('\', '/'))))
    [void]$cfg.AppendLine('url = ' + (Tirnak $url))
  }
  [IO.File]::WriteAllText($cfgYol, $cfg.ToString(), (New-Object System.Text.UTF8Encoding $false)) # BOM'suz: curl BOM'u tanımıyor
  $script:biten = 0
  & curl.exe -u "${Kullanici}:$sifre" -K $cfgYol 2>$null | ForEach-Object {
    if ($_ -match '^2\d\d$') {
      $script:biten++
      $n = $bas + $script:biten
      Write-Progress -Activity 'FTP yükleme' -Status "$n / $toplam" -PercentComplete ([Math]::Min(100, $n * 100 / $toplam))
    }
  }
  $script:kod = $LASTEXITCODE
  return $script:biten
}

Write-Host "$toplam dosya yükleniyor -> $Sunucu/$Klasor $(if ($SifresizBaglanti) { '(ŞİFRESİZ bağlantı)' } else { '(şifreli bağlantı)' })..."
$sira = [Math]::Max(0, $Baslangic)
$deneme = 0
$kesinti = 0
try {
  $ErrorActionPreference = 'Continue' # curl'ün hata çıktısı betiği yarıda kesmesin, kodu okunur
  while ($sira -lt $toplam) {
    $n = Yukle $sira
    $sira += $n
    if ($script:kod -eq 0) { break }
    if ($script:kod -eq 67) { Write-Host 'Giriş reddedildi: şifre yanlış.' -ForegroundColor Red; exit 67 }
    $kesinti++
    if ($n -gt 0) { $deneme = 0 } else { $deneme++ }
    if ($deneme -ge 5) {
      Write-Host "Aynı dosyada 5 kez kesildi (curl kodu $($script:kod)): $($dosyalar[$sira].FullName)" -ForegroundColor Red
      Write-Host "Kaldığı yerden devam için komutun sonuna ekleyin:  -Baslangic $sira" -ForegroundColor Yellow
      exit $script:kod
    }
    Start-Sleep -Seconds 1
  }
} finally {
  $sifre = $null
  Remove-Item $cfgYol -ErrorAction SilentlyContinue
}
Write-Progress -Activity 'FTP yükleme' -Completed
Write-Host "Yükleme bitti: $toplam / $toplam dosya$(if ($kesinti) { " ($kesinti kesinti, kaldığı yerden devam edildi)" })." -ForegroundColor Green

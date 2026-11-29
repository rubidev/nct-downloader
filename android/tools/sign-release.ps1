# Ký APK phát hành của NCT Downloader bằng khóa riêng.
# - Lần đầu: tạo keystore (RSA 2048, hạn 30 năm). CẤT GIỮ file .jks + mật khẩu: mất là không phát hành
#   bản cập nhật được (người dùng sẽ phải gỡ app cũ).
# - Mật khẩu chỉ nhập ở đây, chỉ tồn tại trong tiến trình này (biến môi trường tạm), không ghi ra file.
#
# Chạy:  powershell -ExecutionPolicy Bypass -File android\tools\sign-release.ps1
#        (mặc định ký modern + legacy; chỉ ký bản x86:  ... -Targets legacy-x86)
#        Bản x86 build bằng: gradlew assembleLegacyRelease -PlegacyAbi=x86, rồi chép
#        app-legacy-release-unsigned.apk sang app\build\outputs\apk\legacy-x86\app-legacy-x86-release-unsigned.apk

param([string[]]$Targets = @('modern', 'legacy'))

$ErrorActionPreference = 'Stop'
$root      = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)          # thư mục extension
$android   = Join-Path $root 'android'
$build     = Join-Path $env:LOCALAPPDATA 'nct-build'
# Công cụ: ưu tiên thư mục .signing-tools trong dự án (JDK + apksigner.jar), sau đó tới bộ build trong LOCALAPPDATA
$tools     = Join-Path $root '.signing-tools'
if (Test-Path (Join-Path $tools 'jdk17\bin\keytool.exe')) {
    $jdk = Join-Path $tools 'jdk17'
    $apksignerJar = Join-Path $tools 'apksigner.jar'
} else {
    $jdk = Join-Path $build 'jdk17'
    $apksignerJar = Join-Path $build 'sdk\build-tools\35.0.0\lib\apksigner.jar'
}
$keytool   = Join-Path $jdk 'bin\keytool.exe'
$java      = Join-Path $jdk 'bin\java.exe'
foreach ($p in @($keytool, $java, $apksignerJar)) {
    if (-not (Test-Path $p)) { throw "Khong tim thay cong cu: $p" }
}
$env:JAVA_HOME = $jdk
$keystore  = Join-Path $build 'keys\nct-release.jks'
$alias     = 'nct-downloader'
$version   = '1.1.0'

function Read-Password([string]$prompt) {
    $s = Read-Host -AsSecureString $prompt
    $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
    try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }
}

$isNew = -not (Test-Path $keystore)
if ($isNew) {
    Write-Host "Chua co khoa ky -> tao moi tai: $keystore" -ForegroundColor Cyan
    $p1 = Read-Password 'Dat mat khau cho khoa ky (toi thieu 6 ky tu)'
    $p2 = Read-Password 'Nhap lai mat khau'
    if ($p1 -ne $p2) { throw 'Hai lan nhap mat khau khong khop.' }
    if ($p1.Length -lt 6) { throw 'Mat khau phai co it nhat 6 ky tu.' }
    $env:NCT_KS_PASS = $p1
    New-Item -ItemType Directory -Force (Split-Path $keystore) | Out-Null
    & $keytool -genkeypair -keystore $keystore -storetype PKCS12 -alias $alias `
        -keyalg RSA -keysize 2048 -validity 10950 `
        -dname 'CN=NCT Downloader, O=saigon.pro, C=VN' `
        -storepass:env NCT_KS_PASS -keypass:env NCT_KS_PASS
    if ($LASTEXITCODE -ne 0) { throw 'Tao khoa that bai.' }
} else {
    Write-Host "Dung khoa ky co san: $keystore" -ForegroundColor Cyan
    $env:NCT_KS_PASS = Read-Password 'Mat khau khoa ky'
}

try {
    $all = @{
        'modern'     = @{ in = 'app\build\outputs\apk\modern\release\app-modern-release-unsigned.apk'; out = "NCT-Downloader-$version.apk" }
        'legacy'     = @{ in = 'app\build\outputs\apk\legacy\release\app-legacy-release-unsigned.apk'; out = "NCT-Downloader-$version-legacy.apk" }
        'legacy-x86' = @{ in = 'app\build\outputs\apk\legacy-x86\app-legacy-x86-release-unsigned.apk'; out = "NCT-Downloader-$version-legacy-x86.apk" }
    }
    $jobs = foreach ($t in $Targets) {
        if (-not $all.ContainsKey($t)) { throw "Target khong hop le: $t (modern | legacy | legacy-x86)" }
        $all[$t]
    }
    foreach ($j in $jobs) {
        $src = Join-Path $android $j.in
        $dst = Join-Path $android $j.out
        if (-not (Test-Path $src)) { throw "Khong thay $src - hay build release truoc." }
        & $java -jar $apksignerJar sign --ks $keystore --ks-key-alias $alias --ks-pass env:NCT_KS_PASS --key-pass env:NCT_KS_PASS --out $dst $src
        if ($LASTEXITCODE -ne 0) { throw "Ky that bai: $($j.out)" }
        Write-Host "Da ky: $dst" -ForegroundColor Green
    }
} finally {
    Remove-Item Env:NCT_KS_PASS -ErrorAction SilentlyContinue
}

if ($isNew) {
    Write-Host ''
    Write-Host 'QUAN TRONG: sao luu file khoa va mat khau o noi an toan:' -ForegroundColor Yellow
    Write-Host "  $keystore" -ForegroundColor Yellow
}
Write-Host 'Xong.' -ForegroundColor Green

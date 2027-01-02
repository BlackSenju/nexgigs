# Makes the signed bundle (.aab) that gets uploaded to Google Play.
#
# Run it yourself, in PowerShell, from any folder:
#
#   & 'C:\path\to\android-app\build-release.ps1' -Keystore 'C:\path\to\nexgigs.keystore'
#
# Leave -Keystore out when the key sits next to this script as nexgigs.keystore.
# The script asks for the key's password (typing stays hidden), uses it for this
# one build and forgets it. Nothing is written to a file and nothing is uploaded.
#
# At the end it checks that the bundle was signed with a key nexgigs.com already
# trusts (public/.well-known/assetlinks.json). If that check fails, don't upload.

param(
    [string]$Keystore = ''
)

$ErrorActionPreference = 'Stop'
$AppDir = $PSScriptRoot
$RepoDir = Split-Path $AppDir -Parent
$Bundle = Join-Path $AppDir 'app\build\outputs\bundle\release\app-release.aab'
$AssetLinks = Join-Path $RepoDir 'public\.well-known\assetlinks.json'
$SecretNames = 'NEXGIGS_KEYSTORE_FILE', 'NEXGIGS_KEYSTORE_PASSWORD', 'NEXGIGS_KEY_PASSWORD', 'NEXGIGS_KEY_ALIAS'

function Stop-WithMessage([string]$Message) {
    Write-Host "STOP: $Message" -ForegroundColor Red
    exit 1
}

function Read-Hidden([string]$Prompt) {
    $secure = Read-Host -Prompt $Prompt -AsSecureString
    return (New-Object System.Net.NetworkCredential('', $secure)).Password
}

function Find-Gradle {
    $onPath = Get-Command gradle -ErrorAction SilentlyContinue
    if ($onPath) { return $onPath.Source }
    $wanted = (Get-Content (Join-Path $AppDir 'gradle\wrapper\gradle-wrapper.properties') |
        Where-Object { $_ -match 'distributionUrl=.*/(gradle-[\d.]+)-bin\.zip' } |
        ForEach-Object { $Matches[1] })
    $found = Get-ChildItem (Join-Path $HOME ".gradle\wrapper\dists\$wanted-bin") -Recurse -Filter 'gradle.bat' -ErrorAction SilentlyContinue |
        Select-Object -First 1
    if ($found) { return $found.FullName }
    Stop-WithMessage "Gradle ($wanted) is not on this computer. Open the android-app folder in Android Studio once, let it sync, then run this again."
}

function Get-BundleFingerprint {
    $keytool = (Get-Command keytool -ErrorAction SilentlyContinue).Source
    if (-not $keytool) { $keytool = 'C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe' }
    if (-not (Test-Path $keytool)) { return $null }
    $lines = & $keytool -printcert -jarfile $Bundle
    foreach ($line in $lines) {
        if ($line -match 'SHA-?256:\s*([0-9A-F:]{95})') { return $Matches[1] }
    }
    return $null
}

# 1. The key file.
if (-not $Keystore) { $Keystore = $env:NEXGIGS_KEYSTORE_FILE }
if (-not $Keystore) { $Keystore = Join-Path $AppDir 'nexgigs.keystore' }
if (-not (Test-Path $Keystore -PathType Leaf)) {
    Stop-WithMessage "No key file at $Keystore. Pass its place with -Keystore 'C:\...\nexgigs.keystore'."
}
$Keystore = (Resolve-Path $Keystore).Path

# 2. Its password, alias and key password, kept in this window's memory only.
$before = @{}
foreach ($name in $SecretNames) { $before[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
try {
    $env:NEXGIGS_KEYSTORE_FILE = $Keystore
    if (-not $env:NEXGIGS_KEYSTORE_PASSWORD) {
        $env:NEXGIGS_KEYSTORE_PASSWORD = Read-Hidden 'Keystore password'
        if (-not $env:NEXGIGS_KEYSTORE_PASSWORD) { Stop-WithMessage 'No password typed.' }
        $alias = Read-Host -Prompt 'Key alias (press Enter for "nexgigs")'
        if ($alias) { $env:NEXGIGS_KEY_ALIAS = $alias }
        $keyPassword = Read-Hidden 'Key password (press Enter if it is the same as the keystore password)'
        if ($keyPassword) { $env:NEXGIGS_KEY_PASSWORD = $keyPassword }
    }

    # 3. Build. "clean" first, so an old bundle can never be mistaken for the new one.
    $gradle = Find-Gradle
    Write-Host "Building the signed bundle (about a minute)..."
    & $gradle --no-daemon --console=plain -q -p $AppDir clean bundleRelease
    if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'The build failed. The lines above say why. A wrong password or alias shows up here.' }
    if (-not (Test-Path $Bundle)) { Stop-WithMessage "The build finished but there is no bundle at $Bundle." }
}
finally {
    foreach ($name in $SecretNames) { [Environment]::SetEnvironmentVariable($name, $before[$name], 'Process') }
}

# 4. Was it signed with a key the site trusts?
$version = (Select-String -Path (Join-Path $AppDir 'app\build.gradle') -Pattern 'versionName "([^"]+)"').Matches[0].Groups[1].Value
$code = (Select-String -Path (Join-Path $AppDir 'app\build.gradle') -Pattern 'versionCode (\d+)').Matches[0].Groups[1].Value
$fingerprint = Get-BundleFingerprint
$trusted = (Get-Content $AssetLinks -Raw | ConvertFrom-Json).target.sha256_cert_fingerprints

Write-Host ''
Write-Host "Bundle:  $Bundle"
Write-Host "Version: $version (code $code)"
if (-not $fingerprint) {
    Stop-WithMessage 'The bundle is not signed (or keytool is missing, so it could not be checked). Do not upload it.'
}
if ($trusted -contains $fingerprint) {
    Write-Host 'Signed with the NexGigs upload key. Ready to upload to Google Play.' -ForegroundColor Green
    exit 0
}
Stop-WithMessage "Signed, but with a different key than nexgigs.com trusts (fingerprint starts $($fingerprint.Substring(0, 8))). Google Play will refuse it. Check which key file you used."

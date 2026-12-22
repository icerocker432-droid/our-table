# Builds OurTable.apk without Gradle.
#
# Pipeline: draw icons -> aapt2 compile -> aapt2 link -> javac -> d8 ->
# zip classes.dex -> zipalign -> apksigner. Requires JDK 17 and Android SDK
# build-tools 34.
#
#   powershell -ExecutionPolicy Bypass -File android\build.ps1
#
# aapt2 cannot open directories whose path contains non-ASCII characters, and
# this repository lives in a Cyrillic folder, so every tool runs inside a plain
# ASCII staging directory and only the finished APK is copied back.

[CmdletBinding()]
param(
    [string]$Sdk,
    [switch]$NoSign,
    [switch]$SkipWeb,
    [switch]$NoArt
)

$ErrorActionPreference = 'Stop'

$root = $PSScriptRoot
$projectRoot = Split-Path -Parent $root
$appMain = Join-Path $root 'app\src\main'
$stage = Join-Path $env:TEMP 'dnd-apk-build'
$out = Join-Path $stage 'out'

if (-not $Sdk) {
    if ($env:ANDROID_SDK_ROOT) { $Sdk = $env:ANDROID_SDK_ROOT }
    elseif ($env:ANDROID_HOME) { $Sdk = $env:ANDROID_HOME }
    else { $Sdk = Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
}

$bt = Join-Path $Sdk 'build-tools\34.0.0'
$androidJar = Join-Path $Sdk 'platforms\android-34\android.jar'

if (-not (Test-Path $androidJar)) {
    throw "Android SDK 34 not found at $Sdk. Install 'platforms;android-34' and 'build-tools;34.0.0'."
}

$javaHome = $env:JAVA_HOME
if (-not $javaHome -or -not (Test-Path (Join-Path $javaHome 'bin\javac.exe'))) {
    $found = Get-Command javac.exe -ErrorAction SilentlyContinue
    if (-not $found) { throw 'JDK not found. Install JDK 17 and set JAVA_HOME.' }
    $javaHome = Split-Path -Parent (Split-Path -Parent $found.Source)
}

$java = Join-Path $javaHome 'bin\java.exe'
$javac = Join-Path $javaHome 'bin\javac.exe'
$jar = Join-Path $javaHome 'bin\jar.exe'
$keytool = Join-Path $javaHome 'bin\keytool.exe'

$aapt2 = Join-Path $bt 'aapt2.exe'
$d8 = Join-Path $bt 'd8.bat'
$zipalign = Join-Path $bt 'zipalign.exe'
$apksigner = Join-Path $bt 'apksigner.bat'

# 0. The web client is bundled into the APK, so build it first. The APK then
#    works with no server at all; the server is only a shared table.
$webDist = Join-Path $projectRoot 'web\dist'
if (-not $SkipWeb) {
    $npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
    if (-not $npm) { $npm = Get-Command npm -ErrorAction Stop }

    Write-Host '--> Build web client' -ForegroundColor Cyan
    Push-Location $projectRoot
    try {
        if ($NoArt) {
            $env:OURTABLE_INCLUDE_ART = '0'
            & node scripts/build-offline-data.mjs
            if ($LASTEXITCODE -ne 0) { throw 'Offline data build failed' }
        }
        & $npm.Source --prefix web run build
        if ($LASTEXITCODE -ne 0) {
            throw "Web build failed with exit code $LASTEXITCODE"
        }
    }
    finally {
        Pop-Location
    }
}
if ($NoArt -and ((Test-Path (Join-Path $webDist 'img')) -or (Test-Path (Join-Path $webDist 'bestiary')))) {
    throw 'PNG folders leaked into a no-art APK build. Build from the public source tree without web/public/img and web/public/bestiary.'
}
if (-not (Test-Path (Join-Path $webDist 'index.html'))) {
    throw "web\dist not found. Run 'npm --prefix web run build' or drop -SkipWeb."
}

function Invoke-Tool {
    param(
        $Exe,
        [string[]]$Arguments = @(),
        $Label
    )

    Write-Host "--> $Label" -ForegroundColor Cyan
    & $Exe @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$Label failed with exit code $LASTEXITCODE"
    }
}

# Fresh staging area with copies of everything the tools need.
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Force -Path $stage | Out-Null
foreach ($dir in @('gen', 'classes', 'dex', 'tools')) {
    New-Item -ItemType Directory -Force -Path (Join-Path $out $dir) | Out-Null
}

$stageMain = Join-Path $stage 'main'
New-Item -ItemType Directory -Force -Path $stageMain | Out-Null
Copy-Item -Path (Join-Path $appMain '*') -Destination $stageMain -Recurse -Force

# The compiled client becomes assets/web inside the APK (served by MainActivity).
# It is added to the archive manually below: aapt2 -A writes backslashes into
# entry names on Windows, and AssetManager would not find them.
$stageWeb = Join-Path $stage 'web-assets'
New-Item -ItemType Directory -Force -Path $stageWeb | Out-Null
Copy-Item -Path (Join-Path $webDist '*') -Destination $stageWeb -Recurse -Force

$resDir = Join-Path $stageMain 'res'
$manifest = Join-Path $stageMain 'AndroidManifest.xml'
$srcDir = Join-Path $stageMain 'java'

# 1. Launcher icons (deterministic, drawn from code).
$iconSource = Join-Path $stage 'IconGen.java'
Copy-Item (Join-Path $root 'tools\IconGen.java') $iconSource -Force
Invoke-Tool $javac @('-encoding', 'UTF-8', '-nowarn', '-d', (Join-Path $out 'tools'), $iconSource) `
    'Compile icon generator'
Invoke-Tool $java @('-Dfile.encoding=UTF-8', '-cp', (Join-Path $out 'tools'), 'IconGen', $resDir) `
    'Draw icons'

# 2. Resources and the binary manifest.
$resZip = Join-Path $out 'res.zip'
$baseApk = Join-Path $out 'base.apk'
Invoke-Tool $aapt2 @('compile', '--dir', $resDir, '-o', $resZip) 'Compile resources'
Invoke-Tool $aapt2 @(
    'link', '-o', $baseApk, '-I', $androidJar, '--manifest', $manifest,
    '--java', (Join-Path $out 'gen'),
    '--min-sdk-version', '24', '--target-sdk-version', '34',
    '--version-code', '6', '--version-name', '1.5',
    $resZip
) 'Link resources'

# 3. Application classes.
$sources = @(
    Get-ChildItem -Path $srcDir, (Join-Path $out 'gen') -Recurse -Filter '*.java' |
        ForEach-Object { $_.FullName }
)
$classesDir = Join-Path $out 'classes'
Invoke-Tool $javac (@(
    '-encoding', 'UTF-8', '-nowarn', '-source', '8', '-target', '8',
    '-bootclasspath', $androidJar, '-classpath', $androidJar,
    '-d', $classesDir
) + $sources) 'Compile Java'

$classesJar = Join-Path $out 'classes.jar'
Invoke-Tool $jar @('cf', $classesJar, '-C', $classesDir, '.') 'Package classes'
Invoke-Tool $d8 @('--release', '--min-api', '24', '--lib', $androidJar,
    '--output', (Join-Path $out 'dex'), $classesJar) 'Compile to dex'

# 4. classes.dex and the bundled web client.
Add-Type -AssemblyName System.IO.Compression.FileSystem
$dexPath = Join-Path $out 'dex\classes.dex'
if (-not (Test-Path $dexPath)) { throw 'd8 produced no classes.dex' }

$archive = [System.IO.Compression.ZipFile]::Open($baseApk, 'Update')
try {
    $existing = $archive.GetEntry('classes.dex')
    if ($existing) { $existing.Delete() }
    [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
        $archive, $dexPath, 'classes.dex', [System.IO.Compression.CompressionLevel]::Optimal)

    # AssetManager needs forward slashes; CreateEntryFromFile keeps the name verbatim.
    $webRoot = (Join-Path $stage 'web-assets').TrimEnd('\')
    Get-ChildItem -Path $webRoot -Recurse -File | ForEach-Object {
        $relative = $_.FullName.Substring($webRoot.Length + 1) -replace '\\', '/'
        [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
            $archive,
            $_.FullName,
            "assets/web/$relative",
            [System.IO.Compression.CompressionLevel]::Optimal)
    }
}
finally {
    $archive.Dispose()
}

# 5. Align, sign, verify. The signed APK stays in the ASCII staging folder
#    until the very last step, because apksigner also receives its path.
$aligned = Join-Path $out 'aligned.apk'
Invoke-Tool $zipalign @('-f', '4', $baseApk, $aligned) 'Align APK'

$signed = Join-Path $out 'OurTable.apk'
$installDir = Join-Path $projectRoot 'install'
New-Item -ItemType Directory -Force -Path $installDir | Out-Null
$variant = if ($NoArt) { '-noart' } else { '' }
$final = Join-Path $installDir "OurTable$variant.apk"

if ($NoSign) {
    Copy-Item $aligned $signed -Force
}
else {
    $ksDir = Join-Path $root 'keystore'
    $ks = Join-Path $ksDir 'dnd-release.jks'
    $pwFile = Join-Path $ksDir 'password.txt'

    if (-not (Test-Path $ks)) {
        New-Item -ItemType Directory -Force -Path $ksDir | Out-Null
        $bytes = New-Object byte[] 16
        $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
        try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
        $pw = -join ($bytes | ForEach-Object { $_.ToString('x2') })
        Set-Content -Path $pwFile -Value $pw -Encoding ASCII -NoNewline

        Invoke-Tool $keytool @(
            '-genkeypair', '-keystore', $ks, '-alias', 'dnd',
            '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10950',
            '-storetype', 'PKCS12',
            '-storepass', $pw, '-keypass', $pw,
            '-dname', 'CN=DND Table, O=Self-hosted, C=RU'
        ) 'Create signing key'
    }

    $pw = (Get-Content -Path $pwFile -Raw).Trim()
    Invoke-Tool $apksigner @(
        'sign', '--ks', $ks, '--ks-key-alias', 'dnd',
        '--ks-pass', "pass:$pw", '--key-pass', "pass:$pw",
        '--out', $signed, $aligned
    ) 'Sign APK'
    Invoke-Tool $apksigner @('verify', '--print-certs', $signed) 'Verify APK'
}

Copy-Item $signed $final -Force

$size = [math]::Round((Get-Item $final).Length / 1KB, 1)
Write-Host ''
Write-Host "APK ready: $final ($size KB)" -ForegroundColor Green
Write-Host 'Our Table is an unofficial project. See LICENSE, LICENSE-CONTENT.md and NOTICE.md before redistribution.'

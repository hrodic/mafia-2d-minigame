# Package the generated GitHub Pages artifact (docs/) as a single versioned
# Windows executable that serves it from 127.0.0.1 in an Edge/Chrome app window.
#
# - Reuses docs/ exactly as published (no source changes, no bundling).
# - Downloads a portable Go toolchain into tools/go/ if missing (git-ignored).
# - Stages docs/ into tools/windows/payload/ (git-ignored) and embeds it.
# - Writes dist/Mafia2D-<GAME_VERSION>-win64.exe (git-ignored).
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File tools/package-windows.ps1
#   powershell -ExecutionPolicy Bypass -File tools/package-windows.ps1 -Build
#
# Nothing is installed system-wide: the toolchain, downloads, module cache,
# payload and output all live inside the repository and are ignored by git.

param(
  [string]$Version,
  [switch]$Build,
  [switch]$Zip,
  [string]$OutDir,
  [string]$GoVersion = '1.27.5'
)

$ErrorActionPreference = 'Stop'
# Progress rendering makes Invoke-WebRequest crawl on large files.
$ProgressPreference = 'SilentlyContinue'

$root = Split-Path -Parent $PSScriptRoot
$docs = Join-Path $root 'docs'
$payload = Join-Path $PSScriptRoot 'windows/payload'
$cache = Join-Path $PSScriptRoot '.cache'
$goHome = Join-Path $PSScriptRoot 'go'
$goExe = Join-Path $goHome 'bin/go.exe'
if (-not $OutDir) { $OutDir = Join-Path $root 'dist' }

if (-not $Version) {
  $versionSource = [IO.File]::ReadAllText((Join-Path $root 'src/config/version.js'))
  $m = [regex]::Match($versionSource, "GAME_VERSION\s*=\s*'([^']+)'")
  if (-not $m.Success) { throw 'Could not read GAME_VERSION from src/config/version.js' }
  $Version = $m.Groups[1].Value
}

if ($Build) {
  Write-Output 'Rebuilding docs/ from src/ ...'
  & (Join-Path $PSScriptRoot 'build-pages.ps1')
  if ($LASTEXITCODE -ne 0) { throw "build-pages.ps1 failed with exit code $LASTEXITCODE" }
}

$entry = Join-Path $docs 'index.html'
$mainModule = Join-Path $docs 'src/main.js'
foreach ($rel in @($entry, $mainModule)) {
  if (-not (Test-Path $rel -PathType Leaf)) {
    throw "missing generated file: $rel (run tools/build-pages.ps1 or pass -Build)"
  }
}

# Soft freshness warning: the exe embeds docs/, so a stale artifact ships stale game.
# Git state beats mtimes here: a checkout rewrites mtimes without changing content.
$git = Get-Command git -ErrorAction SilentlyContinue
$staleSource = $false
if ($git) {
  $srcDirty = @(& git status --porcelain -- index.html styles.css src 2>$null)
  $docsDirty = @(& git status --porcelain -- docs 2>$null)
  $staleSource = ($srcDirty.Count -gt 0) -and ($docsDirty.Count -eq 0)
} else {
  $newestSource = Get-ChildItem (Join-Path $root 'src') -Recurse -Filter *.js |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
  $staleSource = $newestSource -and
    ($newestSource.LastWriteTime -gt (Get-Item $mainModule).LastWriteTime.AddMinutes(2))
}
if ($staleSource) {
  Write-Output 'WARNING: src/ or index.html changed but docs/ did not; pass -Build to refresh the artifact.'
}

if (Test-Path (Join-Path $docs 'src/tests')) {
  throw 'refusing to package: docs/src/tests must not exist'
}

$zipName = "go$GoVersion.windows-amd64.zip"
$goZip = Join-Path $cache $zipName
if (-not (Test-Path $goExe -PathType Leaf)) {
  Write-Output "Go toolchain not found; fetching portable $zipName (one-time) ..."
  New-Item -ItemType Directory -Force -Path $cache | Out-Null
  if (-not (Test-Path $goZip -PathType Leaf)) {
    $url = "https://go.dev/dl/$zipName"
    $partial = "$goZip.part"
    if (Test-Path $partial) { Remove-Item -Force $partial }
    if (Get-Command curl.exe -ErrorAction SilentlyContinue) {
      # curl.exe ships with Windows 10 1803+ and is far faster than HttpWebRequest here.
      & curl.exe --location --fail --retry 3 --silent --show-error -o $partial $url
      if ($LASTEXITCODE -ne 0) { throw "curl failed to download $url (exit $LASTEXITCODE)" }
    } else {
      Invoke-WebRequest -UseBasicParsing $url -OutFile $partial
    }
    Move-Item -Force $partial $goZip
  }

  # Official manifest checksum: a truncated download fails here, not mid-build.
  $manifest = Invoke-RestMethod -UseBasicParsing 'https://go.dev/dl/?mode=json'
  $release = $manifest | Where-Object { $_.version -eq "go$GoVersion" } | Select-Object -First 1
  $file = if ($release) { $release.files | Where-Object { $_.filename -eq $zipName } | Select-Object -First 1 }
  if ($file) {
    $hash = (Get-FileHash -Algorithm SHA256 $goZip).Hash.ToLowerInvariant()
    if ($hash -ne $file.sha256) {
      Remove-Item -Force $goZip
      throw "checksum mismatch for ${zipName}: expected $($file.sha256), got $hash"
    }
  } else {
    Write-Output "WARNING: go$GoVersion is not in the public manifest; skipping checksum."
  }

  $extract = Join-Path $cache "extract-go$GoVersion"
  if (Test-Path $extract) { Remove-Item -Recurse -Force $extract }
  New-Item -ItemType Directory -Path $extract | Out-Null
  if (Get-Command tar -ErrorAction SilentlyContinue) {
    tar -xf $goZip -C $extract
  } else {
    Expand-Archive -LiteralPath $goZip -DestinationPath $extract
  }
  if (Test-Path $goHome) { Remove-Item -Recurse -Force $goHome }
  Move-Item (Join-Path $extract 'go') $goHome
  Remove-Item -Recurse -Force $extract
}
if (-not (Test-Path $goExe -PathType Leaf)) { throw "Go bootstrap failed: $goExe missing" }

# Keep every build artifact inside the repository.
$env:GOCACHE = Join-Path $PSScriptRoot '.gocache'
$env:GOMODCACHE = Join-Path $PSScriptRoot '.gomodcache'
$env:GOPATH = Join-Path $PSScriptRoot '.gopath'
$env:GOTOOLCHAIN = 'local'
$env:CGO_ENABLED = '0'
$env:GOOS = 'windows'
$env:GOARCH = 'amd64'

if (Test-Path $payload) { Remove-Item -Recurse -Force $payload }
New-Item -ItemType Directory -Path $payload | Out-Null
Get-ChildItem $docs -Force | Copy-Item -Destination $payload -Recurse -Force
$payloadFiles = @(Get-ChildItem $payload -Recurse -File -Force).Count
$payloadBytes = (Get-ChildItem $payload -Recurse -File -Force | Measure-Object Length -Sum).Sum
Write-Output ("Staged payload: {0} files, {1:N1} MB" -f $payloadFiles, ($payloadBytes / 1MB))

if (-not (Test-Path $OutDir)) { New-Item -ItemType Directory -Path $OutDir | Out-Null }
$out = Join-Path $OutDir "Mafia2D-$Version-win64.exe"
if (Test-Path $out) {
  try {
    Remove-Item -Force $out
  } catch {
    throw "cannot replace $out - close the running game (or any File Explorer preview of it) and retry"
  }
}

$stamp = [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ')
$ldflags = "-s -w -X main.buildVersion=$Version -X main.buildTime=$stamp"
Push-Location (Join-Path $PSScriptRoot 'windows')
try {
  & $goExe build -trimpath -buildvcs=false -ldflags $ldflags -o $out .
  if ($LASTEXITCODE -ne 0) { throw "go build failed with exit code $LASTEXITCODE" }
} finally {
  Pop-Location
}

if (-not (Test-Path $out -PathType Leaf)) { throw "build produced no executable: $out" }
Remove-Item -Recurse -Force $payload

$exeMb = [math]::Round((Get-Item $out).Length / 1MB, 1)
$reported = & $out --version
Write-Output "Built $out ($exeMb MB)"
Write-Output "  $reported"

if ($Zip) {
  # itch.io wants the executable at the zip root, next to a short player note.
  $stage = Join-Path $OutDir '.pack'
  if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
  New-Item -ItemType Directory -Path $stage | Out-Null
  Copy-Item $out $stage
  $note = @"
Hrodic's Mafia 2D $Version - Windows
====================================

Double-click Mafia2D-$Version-win64.exe to play. Windows 10 or 11.

- The game opens in an Edge or Chrome app window and keeps a small console
  window open; closing that console quits the game.
- Single player and same-PC multiplayer (a second tab) work with no internet.
- Cross-machine multiplayer needs internet for the public signaling relays.
- Flags: -browser default (system browser), -browser none, -port 9000, --version.

Requires Microsoft Edge or Google Chrome. No installer, no admin rights,
nothing is written outside the temporary browser profile.
"@
  [IO.File]::WriteAllText((Join-Path $stage 'README.txt'), $note, (New-Object System.Text.UTF8Encoding($false)))
  $zipPath = Join-Path $OutDir "Mafia2D-$Version-win64.zip"
  if (Test-Path $zipPath) { Remove-Item -Force $zipPath }
  Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zipPath
  Remove-Item -Recurse -Force $stage
  $zipMb = [math]::Round((Get-Item $zipPath).Length / 1MB, 1)
  Write-Output "Zipped $zipPath ($zipMb MB): executable + README.txt at the archive root"
}

Write-Output "Run it, or smoke it headless: `"$out`" -browser none"

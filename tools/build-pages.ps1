# Build the GitHub Pages artifact in docs/ from the zero-build source.
# - Minifies each src/**/*.js in place; does not bundle modules.
# - Copies index.html, styles.css, favicon.ico and .nojekyll.
# - Replaces only generated docs/src, index.html, styles.css, favicon.ico and .nojekyll.
# - Preserves docs/assets/ (static soundtrack/art assets) in place.
# - Never copies tests or test pages.
# Usage: powershell -ExecutionPolicy Bypass -File tools/build-pages.ps1

param(
  [string]$EsbuildVersion = '0.28.2',
  [string]$TailwindVersion = '3.4.17'
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = Split-Path -Parent $PSScriptRoot
$src = Join-Path $root 'src'
$docs = Join-Path $root 'docs'
$docsTmp = Join-Path $root 'docs.tmp'
$esbuild = Join-Path $PSScriptRoot 'esbuild.exe'
$tailwind = Join-Path $PSScriptRoot 'tailwindcss.exe'
$tailwindOut = Join-Path $docs 'assets/vendor/tailwind.css'

if (-not (Test-Path $esbuild -PathType Leaf)) {
  Write-Output "esbuild not found; downloading @esbuild/win32-x64@$EsbuildVersion ..."
  $tmp = Join-Path $env:TEMP "mafia-esbuild-$EsbuildVersion"
  if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
  New-Item -ItemType Directory -Path $tmp | Out-Null
  $tgz = Join-Path $tmp "win32-x64-$EsbuildVersion.tgz"
  Invoke-WebRequest -UseBasicParsing `
    "https://registry.npmjs.org/@esbuild/win32-x64/-/win32-x64-$EsbuildVersion.tgz" `
    -OutFile $tgz
  tar -xzf $tgz -C $tmp
  Copy-Item (Join-Path $tmp 'package/esbuild.exe') $esbuild -Force
  Remove-Item -Recurse -Force $tmp
}

if (-not (Test-Path $tailwind -PathType Leaf)) {
  Write-Output "Tailwind CLI not found; downloading tailwindcss-windows-x64@$TailwindVersion ..."
  $url = "https://github.com/tailwindlabs/tailwindcss/releases/download/v$TailwindVersion/tailwindcss-windows-x64.exe"
  $partial = "$tailwind.part"
  if (Get-Command curl.exe -ErrorAction SilentlyContinue) {
    & curl.exe --location --fail --retry 3 --silent --show-error -o $partial $url
    if ($LASTEXITCODE -ne 0) { throw "curl failed to download $url (exit $LASTEXITCODE)" }
  } else {
    Invoke-WebRequest -UseBasicParsing $url -OutFile $partial
  }
  Move-Item -Force $partial $tailwind
}

if (Test-Path $docsTmp) { Remove-Item -Recurse -Force $docsTmp }
New-Item -ItemType Directory -Path $docsTmp | Out-Null
$docsSrc = Join-Path $docsTmp 'src'
New-Item -ItemType Directory -Path $docsSrc | Out-Null

$indexSource = [IO.File]::ReadAllText((Join-Path $root 'index.html'))
$indexSource = $indexSource -replace '(<meta\s+name="music-base"\s+content=")[^"]*(")', '${1}./assets/music/${2}'
$indexSource = $indexSource -replace '(<meta\s+name="asset-base"\s+content=")[^"]*(")', '${1}./assets/${2}'
# Source references the dev copy under docs/; the published artifact serves assets at its root.
$indexSource = $indexSource -replace '(<link\s+rel="stylesheet"\s+href=")\./docs/assets/vendor/tailwind\.css(")', '${1}./assets/vendor/tailwind.css${2}'
[IO.File]::WriteAllText(
  (Join-Path $docsTmp 'index.html'),
  $indexSource,
  (New-Object System.Text.UTF8Encoding($false))
)
Copy-Item (Join-Path $root 'styles.css') (Join-Path $docsTmp 'styles.css')
Copy-Item (Join-Path $root 'favicon.ico') (Join-Path $docsTmp 'favicon.ico')
Copy-Item (Join-Path $root '.nojekyll') (Join-Path $docsTmp '.nojekyll')

$syncMusic = Join-Path $PSScriptRoot 'sync-music.ps1'
if (Test-Path $syncMusic -PathType Leaf) {
  & $syncMusic -Root $root
}

# Compile Tailwind from the markup/JS class strings into a static stylesheet:
# no CDN request and no browser JIT at runtime.
$tailwindDir = Split-Path -Parent $tailwindOut
if (-not (Test-Path $tailwindDir)) { New-Item -ItemType Directory -Path $tailwindDir | Out-Null }
Push-Location $root
try {
  # The standalone CLI ships an old caniuse snapshot; silence its stderr warning.
  $env:BROWSERSLIST_IGNORE_OLD_DATA = '1'
  & $tailwind --config (Join-Path $root 'tailwind.config.js') `
    --input (Join-Path $root 'tailwind.input.css') `
    --output $tailwindOut --minify
  if ($LASTEXITCODE -ne 0) { throw "tailwind CLI failed with exit code $LASTEXITCODE" }
} finally {
  Pop-Location
}
$tailwindBytes = (Get-Item $tailwindOut).Length
if ($tailwindBytes -lt 4000) { throw "tailwind.css is suspiciously small ($tailwindBytes bytes); content scan failed" }
$tailwindText = [IO.File]::ReadAllText($tailwindOut)
if (-not $tailwindText.Contains('--tw-')) { throw 'tailwind.css has no utilities; check tailwind.config.js content globs' }

$entries = @(Get-ChildItem $src -Recurse -Filter *.js | ForEach-Object { $_.FullName })
if ($entries.Count -eq 0) { throw 'No source modules found under src/' }

& $esbuild @entries '--minify' '--format=esm' '--target=es2020' `
  "--outdir=$docsSrc" "--outbase=$src" '--log-level=warning'
if ($LASTEXITCODE -ne 0) { throw "esbuild failed with exit code $LASTEXITCODE" }

$required = @(
  'index.html',
  'styles.css',
  'favicon.ico',
  '.nojekyll',
  'src/main.js',
  'src/net/mpNet.js'
)
foreach ($rel in $required) {
  if (-not (Test-Path (Join-Path $docsTmp $rel) -PathType Leaf)) {
    throw "docs build is missing $rel"
  }
}
if (Test-Path (Join-Path $docsTmp 'src/tests')) { throw 'tests must not be copied into docs/' }
if (Get-ChildItem $docsTmp -Recurse -Filter *.test.js) { throw 'test files must not be copied into docs/' }
if (-not (Test-Path (Join-Path $docs 'assets/vendor/tailwind.css') -PathType Leaf)) {
  throw 'docs/assets/vendor/tailwind.css is missing'
}

if (-not (Test-Path $docs -PathType Container)) {
  New-Item -ItemType Directory -Path $docs | Out-Null
}
$docsSrc = Join-Path $docs 'src'
if (Test-Path $docsSrc -PathType Container) {
  Remove-Item -Recurse -Force $docsSrc
}
Move-Item (Join-Path $docsTmp 'src') $docsSrc
Copy-Item (Join-Path $docsTmp 'index.html') (Join-Path $docs 'index.html') -Force
Copy-Item (Join-Path $docsTmp 'styles.css') (Join-Path $docs 'styles.css') -Force
Copy-Item (Join-Path $docsTmp 'favicon.ico') (Join-Path $docs 'favicon.ico') -Force
Copy-Item (Join-Path $docsTmp '.nojekyll') (Join-Path $docs '.nojekyll') -Force
Remove-Item -Recurse -Force $docsTmp

$jsCount = @(Get-ChildItem (Join-Path $docs 'src') -Recurse -Filter *.js).Count
$assetNote = if (Test-Path (Join-Path $docs 'assets')) { ' + preserved assets' } else { '' }
$tailwindKb = [math]::Round((Get-Item $tailwindOut).Length / 1KB, 1)
Write-Output "Built docs/: $jsCount minified modules + index.html + styles.css + .nojekyll + tailwind.css ($tailwindKb KB)$assetNote"

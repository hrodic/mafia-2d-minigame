# Refresh vendored runtime dependencies: the game must not fetch code from a CDN.
#
# - Downloads the pinned Trystero 0.27 ESM bundles into src/vendor/ (tracked) so
#   cross-machine signaling loads from the same origin, offline included.
# - Downloads the pinned Tailwind 3.4 standalone CLI into tools/ (git-ignored) so
#   tools/build-pages.ps1 can compile a static stylesheet instead of running the
#   browser JIT.
# - Refreshes the third-party license texts shipped in docs/assets/third-party/.
#
# Bump the versions here, run this script, rebuild docs/ and commit src/vendor/,
# tailwind.config.js, the license texts and the regenerated docs/.
#
# Usage: powershell -ExecutionPolicy Bypass -File tools/vendor-assets.ps1 [-Force]

param(
  [string]$TrysteroVersion = '0.27.0',
  [string]$TailwindVersion = '3.4.17',
  [switch]$Force
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$root = Split-Path -Parent $PSScriptRoot
$vendorDir = Join-Path $root 'src/vendor'
$licenseDir = Join-Path $root 'docs/assets/third-party'
$tailwindExe = Join-Path $PSScriptRoot 'tailwindcss.exe'
$cache = Join-Path $PSScriptRoot '.cache'

New-Item -ItemType Directory -Force -Path $vendorDir, $licenseDir, $cache | Out-Null

function Get-RemoteFile([string]$Url, [string]$Path) {
  $partial = "$Path.part"
  if (Test-Path $partial) { Remove-Item -Force $partial }
  if (Get-Command curl.exe -ErrorAction SilentlyContinue) {
    & curl.exe --location --fail --retry 3 --silent --show-error -o $partial $Url
    if ($LASTEXITCODE -ne 0) { throw "curl failed for $Url (exit $LASTEXITCODE)" }
  } else {
    Invoke-WebRequest -UseBasicParsing $Url -OutFile $partial
  }
  Move-Item -Force $partial $Path
}

function Get-RemoteText([string]$Url) {
  $tmp = Join-Path $cache ([IO.Path]::GetRandomFileName())
  try {
    Get-RemoteFile $Url $tmp
    return [IO.File]::ReadAllText($tmp)
  } finally {
    if (Test-Path $tmp) { Remove-Item -Force $tmp }
  }
}

# --- Trystero -------------------------------------------------------------
# The esm.sh `?bundle` entry point is a one-line re-export shim; the real
# self-contained bundle lives at /es2022/<pkg>.bundle.mjs.
$trysteroHeader = @(
  '/*!'
  ' * Trystero 0.27.0 (@trystero-p2p/{0}) — MIT, Copyright (c) 2021 Dan Motzenbecker.'
  ' * Vendored verbatim from https://esm.sh/@trystero-p2p/{0}@0.27.0/es2022/{0}.bundle.mjs'
  ' * Self-contained ESM bundle: no external imports, so the game never fetches'
  ' * signaling code from a CDN. Regenerate with tools/vendor-assets.ps1; do not edit.'
  ' */'
) -join "`n"

foreach ($pkg in @('nostr', 'mqtt')) {
  $target = Join-Path $vendorDir "trystero-$pkg.js"
  if ((Test-Path $target) -and -not $Force) {
    Write-Output "keep src/vendor/trystero-$pkg.js (use -Force to refresh)"
    continue
  }
  $url = "https://esm.sh/@trystero-p2p/$pkg@$TrysteroVersion/es2022/$pkg.bundle.mjs"
  Write-Output "vendoring @trystero-p2p/$pkg@$TrysteroVersion ..."
  $tmp = Join-Path $cache "trystero-$pkg.js"
  Get-RemoteFile $url $tmp
  $body = [IO.File]::ReadAllText($tmp)
  if ($body -match '(?m)^\s*(import|export)\s.*from\s*["''](?!/)' -or $body -match 'import\(\s*["'']https?:') {
    throw "trystero-$pkg.js still references external modules; refusing to vendor it"
  }
  if ($body -notmatch 'joinRoom') { throw "trystero-$pkg.js does not export joinRoom" }
  $header = $trysteroHeader -replace '\{0\}', $pkg
  [IO.File]::WriteAllText($target, "$header`n$body", (New-Object System.Text.UTF8Encoding($false)))
  Remove-Item -Force $tmp
}

# --- Licenses -------------------------------------------------------------
Get-RemoteText "https://unpkg.com/@trystero-p2p/nostr@$TrysteroVersion/LICENSE" |
  Set-Content (Join-Path $licenseDir 'LICENSE-trystero.txt') -NoNewline
Get-RemoteText "https://unpkg.com/tailwindcss@$TailwindVersion/LICENSE" |
  Set-Content (Join-Path $licenseDir 'LICENSE-tailwind.txt') -NoNewline
Write-Output 'refreshed docs/assets/third-party/LICENSE-{trystero,tailwind}.txt'

# --- Tailwind CLI ---------------------------------------------------------
if ((Test-Path $tailwindExe -PathType Leaf) -and -not $Force) {
  Write-Output 'keep tools/tailwindcss.exe (use -Force to refresh)'
} else {
  Write-Output "downloading Tailwind $TailwindVersion standalone CLI ..."
  Get-RemoteFile `
    "https://github.com/tailwindlabs/tailwindcss/releases/download/v$TailwindVersion/tailwindcss-windows-x64.exe" `
    $tailwindExe
  $reported = & $tailwindExe --help 2>&1 | Select-Object -First 2
  Write-Output "  $($reported -join ' ')"
}

Write-Output 'Done. Next: tools/build-pages.ps1, then commit src/vendor/ and docs/.'

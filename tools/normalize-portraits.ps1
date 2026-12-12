# Portrait asset normalizer.
#
# Downscales the high-resolution masters in assets-src/portraits/ into the shipped
# 320x320 PNGs under docs/assets/portraits/. Masters are never shipped and are
# committed as the source of truth; see assets-src/README.md.
#
# 320 is the export size because the largest on-screen use is a 160 px banner tile
# at 2x device pixel ratio. The source batch is already framed correctly (head top
# at 5-7% of height, shoulders bleeding off three edges), so this is a straight
# downscale only: no trim, no crop, no re-centre, no padding.
#
# Uses System.Drawing only. No installs, no npm, no ImageMagick.

[CmdletBinding()]
param(
  [string]$SourceDir = 'assets-src/portraits',
  [string]$TargetDir = 'docs/assets/portraits',
  [int]$Size = 320
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$sourcePath = Join-Path $root $SourceDir
$targetPath = Join-Path $root $TargetDir

if (-not (Test-Path $sourcePath -PathType Container)) {
  throw "source directory not found: $SourceDir"
}
if (-not (Test-Path $targetPath -PathType Container)) {
  New-Item -ItemType Directory -Path $targetPath -Force | Out-Null
}

$masters = @(Get-ChildItem $sourcePath -Filter *.png -File | Sort-Object Name)
if ($masters.Count -eq 0) {
  throw "no PNG masters found in $SourceDir"
}

$totalBytes = 0
$failed = @()

foreach ($file in $masters) {
  $bitmap = $null
  try {
    $bitmap = [System.Drawing.Bitmap]::FromFile($file.FullName)
  } catch {
    $failed += "$($file.Name): cannot read image"
    continue
  }

  try {
    if ($bitmap.Width -ne $bitmap.Height) {
      $failed += "$($file.Name): not square ($($bitmap.Width)x$($bitmap.Height))"
      continue
    }
    if ($bitmap.PixelFormat -ne [System.Drawing.Imaging.PixelFormat]::Format32bppArgb) {
      Write-Warning "$($file.Name): expected alpha (Format32bppArgb), got $($bitmap.PixelFormat)"
    }

    # Report the content top so framing drift in a new master is visible, not silent.
    $step = [Math]::Max(1, [Math]::Floor($bitmap.Width / 240))
    $topRow = -1
    for ($y = 0; $y -lt $bitmap.Height -and $topRow -lt 0; $y += $step) {
      for ($x = 0; $x -lt $bitmap.Width; $x += $step) {
        if ($bitmap.GetPixel($x, $y).A -gt 8) {
          $topRow = $y
          break
        }
      }
    }
    $topPercent = if ($topRow -ge 0) { 100.0 * $topRow / $bitmap.Height } else { -1 }
    if ($topRow -lt 0) {
      $failed += "$($file.Name): fully transparent"
      continue
    }
    if ($topPercent -lt 3 -or $topPercent -gt 10) {
      Write-Warning ("{0}: content top at {1:N1}% of height; expected 3-10%" -f $file.Name, $topPercent)
    }

    $target = New-Object System.Drawing.Bitmap $Size, $Size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    try {
      $graphics = [System.Drawing.Graphics]::FromImage($target)
      try {
        $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
        $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
        $graphics.Clear([System.Drawing.Color]::Transparent)
        $graphics.DrawImage($bitmap, 0, 0, $Size, $Size)
      } finally {
        $graphics.Dispose()
      }

      $outFile = Join-Path $targetPath $file.Name
      $target.Save($outFile, [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
      $target.Dispose()
    }

    $bytes = (Get-Item $outFile).Length
    $totalBytes += $bytes
    '{0,-16} {1}x{1} {2,7:N1} KB   top {3:N1}%' -f $file.Name, $Size, ($bytes / 1KB), $topPercent
  } finally {
    $bitmap.Dispose()
  }
}

if ($failed.Count -gt 0) {
  foreach ($message in $failed) { Write-Error $message -ErrorAction Continue }
  throw ("portrait normalization failed for {0} file(s)" -f $failed.Count)
}

$written = @(Get-ChildItem $targetPath -Filter *.png -File)
"OK: {0} portrait(s) -> {1} ({2:N0} KB total)" -f $written.Count, $TargetDir, ($totalBytes / 1KB)

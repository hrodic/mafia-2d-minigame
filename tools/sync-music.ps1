# Regenerate assets/music/playlist.json from the audio files in that folder.
# Called by tools/serve.ps1 and tools/build-pages.ps1.
# Usage: powershell -ExecutionPolicy Bypass -File tools/sync-music.ps1

param(
  [string]$Root = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = 'Stop'
$musicDir = Join-Path $Root 'docs/assets/music'
if (-not (Test-Path $musicDir -PathType Container)) {
  New-Item -ItemType Directory -Path $musicDir | Out-Null
}

$extensions = @('.mp3', '.ogg', '.wav', '.m4a', '.flac')
$files = @(
  Get-ChildItem $musicDir -File |
    Where-Object { $extensions -contains $_.Extension.ToLowerInvariant() } |
    Sort-Object {
      [regex]::Replace($_.Name, '\d+', { param($m) $m.Value.PadLeft(10, '0') })
    }
)

$escaped = @(
  $files | ForEach-Object {
    '"' + ($_.Name -replace '\\', '\\\\' -replace '"', '\"') + '"'
  }
)
$json = '[' + ($escaped -join ',') + ']'
$outFile = Join-Path $musicDir 'playlist.json'
[System.IO.File]::WriteAllText($outFile, $json, (New-Object System.Text.UTF8Encoding($false)))
Write-Output "Music playlist: $($files.Count) track(s)"

$ErrorActionPreference = 'Stop'

$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$cacheRoot = Join-Path $projectRoot '.cache'
$localNodeDirectory = Join-Path $projectRoot '.build\node'

$env:ELECTRON_CACHE = Join-Path $cacheRoot 'electron'
$env:ELECTRON_BUILDER_CACHE = Join-Path $cacheRoot 'electron-builder'
$env:npm_config_cache = Join-Path $cacheRoot 'npm'

if (Test-Path -LiteralPath $localNodeDirectory) {
  $env:Path = "$localNodeDirectory;$env:Path"
}

Set-Location $projectRoot

$builder = Join-Path $projectRoot 'node_modules\.bin\electron-builder.cmd'
if (-not (Test-Path -LiteralPath $builder)) {
  throw 'electron-builder is missing. Run npm install first.'
}

& $builder --win portable --x64
if ($LASTEXITCODE -ne 0) {
  throw "electron-builder failed with exit code $LASTEXITCODE"
}

$artifact = Get-ChildItem -LiteralPath (Join-Path $projectRoot 'dist') -Filter 'FramePick-*-win-x64.exe' |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 1

if (-not $artifact) {
  throw 'Build completed, but the portable exe was not found.'
}

Write-Output "BUILT=$($artifact.FullName)"
Write-Output "SIZE=$($artifact.Length)"

$ErrorActionPreference = 'Stop'

$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$sourceDir = Join-Path $projectRoot 'dist\win-unpacked'

if (Test-Path -LiteralPath 'E:\') {
  $installRoot = 'E:\FramePick'
} elseif (Test-Path -LiteralPath 'D:\') {
  $installRoot = 'D:\FramePick'
} else {
  $installRoot = Join-Path $env:LOCALAPPDATA 'Programs\FramePick'
}

$appDir = Join-Path $installRoot 'App'
$startMenuDir = [Environment]::GetFolderPath('Programs')

if (-not (Test-Path -LiteralPath $sourceDir)) {
  throw 'Application files not found.'
}

if (-not (Test-Path -LiteralPath $appDir)) {
  New-Item -ItemType Directory -Path $appDir -Force | Out-Null
}

& robocopy $sourceDir $appDir /E /R:2 /W:1 | Out-Null
if ($LASTEXITCODE -gt 8) {
  throw "Unable to copy application files. Robocopy exit code: $LASTEXITCODE"
}

$exe = Get-ChildItem -LiteralPath $appDir -Filter '*.exe' -File |
  Where-Object { $_.Name -notlike 'elevate*' } |
  Select-Object -First 1

if (-not $exe) {
  throw 'Application executable not found.'
}

$shortcutName = ([char]0x5E27).ToString() + ([char]0x53D6).ToString() + ' FramePick.lnk'
$shortcutPath = Join-Path $startMenuDir $shortcutName
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $exe.FullName
$shortcut.WorkingDirectory = $appDir
$shortcut.IconLocation = "$($exe.FullName),0"
$shortcut.Description = 'FramePick video still capture'
$shortcut.WindowStyle = 1
$shortcut.Save()

$verifiedShortcut = $shell.CreateShortcut($shortcutPath)
Write-Output "APP_DIR=$appDir"
Write-Output "APP_EXE=$($exe.FullName)"
Write-Output "START_MENU=$shortcutPath"
Write-Output "TARGET=$($verifiedShortcut.TargetPath)"

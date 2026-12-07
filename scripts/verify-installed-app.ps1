$ErrorActionPreference = 'Stop'

if (Test-Path -LiteralPath 'E:\FramePick\App') {
  $appDir = 'E:\FramePick\App'
} elseif (Test-Path -LiteralPath 'D:\FramePick\App') {
  $appDir = 'D:\FramePick\App'
} else {
  $appDir = Join-Path $env:LOCALAPPDATA 'Programs\FramePick\App'
}

$startMenuDir = [Environment]::GetFolderPath('Programs')
$shortcutName = ([char]0x5E27).ToString() + ([char]0x53D6).ToString() + ' FramePick.lnk'
$shortcutPath = Join-Path $startMenuDir $shortcutName
$exe = Get-ChildItem -LiteralPath $appDir -Filter '*.exe' -File |
  Where-Object { $_.Name -notlike 'elevate*' } |
  Select-Object -First 1

if (-not (Test-Path -LiteralPath $shortcutPath)) {
  throw 'Start menu shortcut not found.'
}
if (-not $exe) {
  throw 'Application executable not found.'
}

Start-Process -FilePath $shortcutPath
Start-Sleep -Seconds 6

$running = Get-CimInstance Win32_Process |
  Where-Object { $_.ExecutablePath -eq $exe.FullName }
if (-not $running) {
  throw 'Application did not start from the Start menu shortcut.'
}

$mainProcess = Get-Process |
  Where-Object {
    $_.MainWindowHandle -ne 0 -and
    $_.Path -eq $exe.FullName
  } |
  Select-Object -First 1

if (-not $mainProcess) {
  throw 'Application main window was not detected.'
}

$null = $mainProcess.CloseMainWindow()
Start-Sleep -Seconds 4

$remaining = @(Get-CimInstance Win32_Process |
  Where-Object { $_.ExecutablePath -eq $exe.FullName })

if ($remaining.Count -gt 0) {
  foreach ($process in $remaining) {
    Stop-Process -Id $process.ProcessId -Force -ErrorAction SilentlyContinue
  }
  throw 'Application processes remained after closing the main window.'
}

Write-Output 'START_MENU_LAUNCH=OK'
Write-Output 'CLEAN_EXIT=OK'
Write-Output 'REMAINING_PROCESSES=0'

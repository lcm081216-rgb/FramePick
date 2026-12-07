Add-Type -AssemblyName System.Drawing

$size = 512
$bitmap = New-Object System.Drawing.Bitmap($size, $size)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$graphics.Clear([System.Drawing.Color]::Transparent)

$rect = New-Object System.Drawing.Rectangle(12, 12, 488, 488)
$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$radius = 116
$diameter = $radius * 2
$path.AddArc($rect.X, $rect.Y, $diameter, $diameter, 180, 90)
$path.AddArc($rect.Right - $diameter, $rect.Y, $diameter, $diameter, 270, 90)
$path.AddArc($rect.Right - $diameter, $rect.Bottom - $diameter, $diameter, $diameter, 0, 90)
$path.AddArc($rect.X, $rect.Bottom - $diameter, $diameter, $diameter, 90, 90)
$path.CloseFigure()

$brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
  $rect,
  [System.Drawing.Color]::FromArgb(255, 255, 193, 92),
  [System.Drawing.Color]::FromArgb(255, 255, 132, 63),
  35
)
$graphics.FillPath($brush, $path)

$innerPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(238, 24, 26, 30), 34)
$innerPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
$innerPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
$innerPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round

$framePath = New-Object System.Drawing.Drawing2D.GraphicsPath
$framePath.AddLine(122, 160, 266, 160)
$framePath.AddLine(266, 160, 266, 352)
$framePath.AddLine(266, 352, 122, 352)
$graphics.DrawPath($innerPen, $framePath)

$triangle = @(
  (New-Object System.Drawing.Point(215, 208)),
  (New-Object System.Drawing.Point(330, 256)),
  (New-Object System.Drawing.Point(215, 304))
)
$graphics.FillPolygon((New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(238, 24, 26, 30))), $triangle)

$glintBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(175, 255, 255, 255))
$graphics.FillEllipse($glintBrush, 355, 342, 54, 54)

$pngPath = Join-Path $PSScriptRoot '..\build\icon.png'
$bitmap.Save(
  [System.IO.Path]::GetFullPath($pngPath),
  [System.Drawing.Imaging.ImageFormat]::Png
)

$iconSizes = @(16, 24, 32, 48, 64, 128, 256)
$pngBlobs = @()
foreach ($iconSize in $iconSizes) {
  $resized = New-Object System.Drawing.Bitmap($iconSize, $iconSize)
  $resizeGraphics = [System.Drawing.Graphics]::FromImage($resized)
  $resizeGraphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $resizeGraphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $resizeGraphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $resizeGraphics.DrawImage($bitmap, 0, 0, $iconSize, $iconSize)
  $memory = New-Object System.IO.MemoryStream
  $resized.Save($memory, [System.Drawing.Imaging.ImageFormat]::Png)
  $pngBlobs += ,$memory.ToArray()
  $memory.Dispose()
  $resizeGraphics.Dispose()
  $resized.Dispose()
}

$icoPath = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\build\icon.ico'))
$stream = [System.IO.File]::Create($icoPath)
$writer = New-Object System.IO.BinaryWriter($stream)
$writer.Write([UInt16]0)
$writer.Write([UInt16]1)
$writer.Write([UInt16]$iconSizes.Count)

$offset = 6 + (16 * $iconSizes.Count)
for ($index = 0; $index -lt $iconSizes.Count; $index++) {
  $iconSize = $iconSizes[$index]
  $blob = $pngBlobs[$index]
  $writer.Write([Byte]$(if ($iconSize -ge 256) { 0 } else { $iconSize }))
  $writer.Write([Byte]$(if ($iconSize -ge 256) { 0 } else { $iconSize }))
  $writer.Write([Byte]0)
  $writer.Write([Byte]0)
  $writer.Write([UInt16]1)
  $writer.Write([UInt16]32)
  $writer.Write([UInt32]$blob.Length)
  $writer.Write([UInt32]$offset)
  $offset += $blob.Length
}

foreach ($blob in $pngBlobs) {
  $writer.Write($blob)
}

$writer.Flush()
$writer.Dispose()
$stream.Dispose()
$graphics.Dispose()
$bitmap.Dispose()

Write-Output 'Created build/icon.png and build/icon.ico'

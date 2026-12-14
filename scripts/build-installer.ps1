$ErrorActionPreference = 'Stop'

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$DistDir = Join-Path $ProjectRoot 'dist'
$ServerDir = Join-Path $ProjectRoot 'server'
$PackageJson = Join-Path $ProjectRoot 'package.json'
$InstallerSrcDir = Join-Path $ProjectRoot 'installer'
$ReleaseDir = Join-Path $ProjectRoot 'release'

if (-not (Test-Path (Join-Path $DistDir 'index.html'))) {
  throw "No se encontró 'dist/index.html'. Ejecuta primero 'npm run build'."
}

$NodeCmd = Get-Command node -ErrorAction Stop
$NodeExePath = $NodeCmd.Source
if (-not (Test-Path $NodeExePath)) {
  throw "No se encontró node.exe en: $NodeExePath"
}

if (-not (Test-Path $ReleaseDir)) {
  New-Item -ItemType Directory -Path $ReleaseDir -Force | Out-Null
}

# Directorio temporal de trabajo
$WorkDir = Join-Path $env:TEMP ("gdia_pkg_" + [Guid]::NewGuid().ToString('N').Substring(0, 8))
$PayloadDir = Join-Path $WorkDir 'payload'
$PortableDir = Join-Path $WorkDir 'portable\Gestor_Documental_IA_Portable'
$SedWorkDir = Join-Path $WorkDir 'sed_files'

New-Item -ItemType Directory -Path $PayloadDir -Force | Out-Null
New-Item -ItemType Directory -Path $PortableDir -Force | Out-Null
New-Item -ItemType Directory -Path $SedWorkDir -Force | Out-Null

function New-AppIconFile {
  param([string]$OutputPath)
  Add-Type -AssemblyName System.Drawing
  $size = 64
  $bmp = New-Object System.Drawing.Bitmap($size, $size)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.Color]::Transparent)

  # Fondo azul oscuro (#23386D)
  $bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 35, 56, 109))
  $rect = New-Object System.Drawing.Rectangle(4, 4, 56, 56)
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $r = 12
  $path.AddArc($rect.X, $rect.Y, $r * 2, $r * 2, 180, 90)
  $path.AddArc($rect.Right - $r * 2, $rect.Y, $r * 2, $r * 2, 270, 90)
  $path.AddArc($rect.Right - $r * 2, $rect.Bottom - $r * 2, $r * 2, $r * 2, 0, 90)
  $path.AddArc($rect.X, $rect.Bottom - $r * 2, $r * 2, $r * 2, 90, 90)
  $path.CloseFigure()
  $g.FillPath($bgBrush, $path)

  # Carpeta blanca estilizada
  $whiteBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
  $g.FillRectangle($whiteBrush, 14, 21, 36, 26)
  $g.FillRectangle($whiteBrush, 14, 17, 16, 6)

  # Lupa azul oscuro dentro de la carpeta
  $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 35, 56, 109), 3.2)
  $g.DrawEllipse($pen, 25, 26, 12, 12)
  $g.DrawLine($pen, 35, 36, 42, 43)

  $g.Dispose()
  $bgBrush.Dispose()
  $whiteBrush.Dispose()
  $pen.Dispose()

  # Guardar como PNG dentro de un contenedor ICO válido (soportado desde Windows Vista+)
  $msPng = New-Object System.IO.MemoryStream
  $bmp.Save($msPng, [System.Drawing.Imaging.ImageFormat]::Png)
  $pngBytes = $msPng.ToArray()
  $msPng.Dispose()
  $bmp.Dispose()

  $fs = [System.IO.File]::Create($OutputPath)
  $bw = New-Object System.IO.BinaryWriter($fs)
  # Header ICONDIR (6 bytes)
  $bw.Write([UInt16]0)
  $bw.Write([UInt16]1)
  $bw.Write([UInt16]1)
  # ICONDIRENTRY (16 bytes)
  $bw.Write([Byte]64)
  $bw.Write([Byte]64)
  $bw.Write([Byte]0)
  $bw.Write([Byte]0)
  $bw.Write([UInt16]1)
  $bw.Write([UInt16]32)
  $bw.Write([UInt32]$pngBytes.Length)
  $bw.Write([UInt32]22)
  $bw.Write($pngBytes)
  $bw.Dispose()
  $fs.Dispose()
}

try {
  Write-Host '1/4 Generando icono y preparando archivos base...'
  $IconFile = Join-Path $PayloadDir 'app.ico'
  New-AppIconFile -OutputPath $IconFile

  Copy-Item -Path $NodeExePath -Destination (Join-Path $PayloadDir 'node.exe') -Force
  Copy-Item -Path $PackageJson -Destination (Join-Path $PayloadDir 'package.json') -Force
  Copy-Item -Path $DistDir -Destination (Join-Path $PayloadDir 'dist') -Recurse -Force
  Copy-Item -Path $ServerDir -Destination (Join-Path $PayloadDir 'server') -Recurse -Force
  Copy-Item -Path (Join-Path $InstallerSrcDir 'uninstall.ps1') -Destination (Join-Path $PayloadDir 'uninstall.ps1') -Force

  foreach ($docFile in @('README.md', 'DIAGRAMA_DE_PROCESOS.md')) {
    $srcDoc = Join-Path $ProjectRoot $docFile
    if (Test-Path $srcDoc) {
      Copy-Item -Path $srcDoc -Destination (Join-Path $PayloadDir $docFile) -Force
    }
  }

  # Incluir dependencias de producción del servidor (para IA local con @xenova/transformers)
  Write-Host '1b/4 Copiando dependencias runtime de IA local...'
  $ProdDeps = & npm ls --omit=dev --all --parseable 2>$null
  $FrontendOnlyPkgs = @('react', 'react-dom', 'lucide-react', 'loose-envify', 'scheduler', 'js-tokens')
  $PayloadNodeModules = Join-Path $PayloadDir 'node_modules'
  $RootNodeModules = Join-Path $ProjectRoot 'node_modules'
  if ($ProdDeps) {
    foreach ($depPath in $ProdDeps) {
      if (-not $depPath -or ($depPath -eq $ProjectRoot)) { continue }
      if (-not $depPath.StartsWith($RootNodeModules, [System.StringComparison]::OrdinalIgnoreCase)) { continue }
      $relPath = $depPath.Substring($RootNodeModules.Length).TrimStart('\', '/')
      # Solo copiar paquetes de primer nivel (los sub-node_modules vienen incluidos en el directorio padre)
      if ($relPath -match '\\node_modules\\' -or $relPath -match '/node_modules/') { continue }
      if ($FrontendOnlyPkgs -contains $relPath) { continue }
      # Omitir onnxruntime-web si ya está onnxruntime-node (reduce tamaño del instalador)
      if ($relPath -eq 'onnxruntime-web') { continue }

      $destPkg = Join-Path $PayloadNodeModules $relPath
      $destParent = Split-Path -Parent $destPkg
      if (-not (Test-Path $destParent)) {
        New-Item -ItemType Directory -Path $destParent -Force | Out-Null
      }
      if (Test-Path $depPath) {
        Copy-Item -Path $depPath -Destination $destPkg -Recurse -Force
      }
    }

    # Conservar únicamente binarios Windows x64 en onnxruntime-node para mantener compacto el instalador
    $OrtNapiDir = Join-Path $PayloadNodeModules 'onnxruntime-node\bin\napi-v3'
    if (Test-Path $OrtNapiDir) {
      Get-ChildItem -Path $OrtNapiDir -Directory | Where-Object { $_.Name -ne 'win32' } | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
      $WinDir = Join-Path $OrtNapiDir 'win32'
      if (Test-Path $WinDir) {
        Get-ChildItem -Path $WinDir -Directory | Where-Object { $_.Name -ne 'x64' } | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
      }
    }
  }

  # Crear paquete ZIP del instalador
  Write-Host '2/4 Empaquetando app_payload.zip...'
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $PayloadZip = Join-Path $SedWorkDir 'app_payload.zip'
  [System.IO.Compression.ZipFile]::CreateFromDirectory(
    $PayloadDir,
    $PayloadZip,
    [System.IO.Compression.CompressionLevel]::Optimal,
    $false
  )

  # Preparar versión Portable (ideal para USB o copiar carpeta completa sin instalar)
  Write-Host '3/4 Generando paquete Portable (.zip)...'
  Copy-Item -Path (Join-Path $PayloadDir '*') -Destination $PortableDir -Recurse -Force
  New-Item -ItemType Directory -Path (Join-Path $PortableDir 'Mis_Documentos') -Force | Out-Null

  $PortableBat = @"
@echo off
chcp 65001 > nul
title Gestor Documental con Agente IA (Portable)
cd /d "%~dp0"
set "APP_WORKSPACE_DIR=%~dp0Mis_Documentos"
set "APP_DATA_DIR=%~dp0datos_app"
set "APP_AUTO_SHUTDOWN=1"
"%~dp0node.exe" "%~dp0server\desktop-main.js"
"@
  [System.IO.File]::WriteAllText((Join-Path $PortableDir 'Iniciar_Portable.bat'), $PortableBat, [System.Text.UTF8Encoding]::new($false))

  $PortableVbs = @"
Set fso = CreateObject("Scripting.FileSystemObject")
baseDir = fso.GetParentFolderName(WScript.ScriptFullName)
Set shell = CreateObject("WScript.Shell")
Set env = shell.Environment("PROCESS")
env("APP_WORKSPACE_DIR") = baseDir & "\Mis_Documentos"
env("APP_DATA_DIR") = baseDir & "\datos_app"
env("APP_AUTO_SHUTDOWN") = "1"
shell.CurrentDirectory = baseDir
shell.Run """" & baseDir & "\node.exe"" """ & baseDir & "\server\desktop-main.js""", 0, False
"@
  Set-Content -Path (Join-Path $PortableDir 'Iniciar_Portable.vbs') -Value $PortableVbs -Encoding Unicode

  $PortableZipOut = Join-Path $ReleaseDir 'Gestor_Documental_IA_Portable.zip'
  if (Test-Path $PortableZipOut) { Remove-Item $PortableZipOut -Force }
  [System.IO.Compression.ZipFile]::CreateFromDirectory(
    (Split-Path -Parent $PortableDir),
    $PortableZipOut,
    [System.IO.Compression.CompressionLevel]::Optimal,
    $false
  )

  # Generar instalador .EXE autocontenido con .NET WinForms + recursos embebidos
  Write-Host '4/4 Compilando instalador Windows (.exe)...'
  Copy-Item -Path (Join-Path $InstallerSrcDir 'install.ps1') -Destination (Join-Path $SedWorkDir 'install.ps1') -Force
  $BootstrapCs = Join-Path $InstallerSrcDir 'SetupBootstrap.cs'
  $CscExe = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
  if (-not (Test-Path $CscExe)) {
    $CscExe = 'C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe'
  }
  if (-not (Test-Path $CscExe)) {
    throw 'No se encontró el compilador .NET Framework (csc.exe) para generar el instalador .exe.'
  }

  $SetupExeOut = Join-Path $ReleaseDir 'Gestor_Documental_IA_Setup.exe'
  if (Test-Path $SetupExeOut) { Remove-Item $SetupExeOut -Force }

  $TempSetupExe = Join-Path $WorkDir 'Gestor_Documental_IA_Setup.exe'
  $cscArgs = @(
    '/nologo',
    '/target:winexe',
    '/optimize+',
    "/win32icon:`"$IconFile`"",
    '/reference:System.dll',
    '/reference:System.Drawing.dll',
    '/reference:System.Windows.Forms.dll',
    "/resource:`"$PayloadZip`",app_payload.zip",
    "/resource:`"$(Join-Path $SedWorkDir 'install.ps1')`",install.ps1",
    "/out:`"$TempSetupExe`"",
    "`"$BootstrapCs`""
  )

  $proc = Start-Process -FilePath $CscExe -ArgumentList $cscArgs -Wait -PassThru -NoNewWindow
  if ($proc.ExitCode -ne 0 -or -not (Test-Path $TempSetupExe)) {
    throw "csc.exe falló con código de salida $($proc.ExitCode)"
  }
  Copy-Item -Path $TempSetupExe -Destination $SetupExeOut -Force

  $setupMb = [math]::Round((Get-Item $SetupExeOut).Length / 1MB, 2)
  $portableMb = [math]::Round((Get-Item $PortableZipOut).Length / 1MB, 2)
  Write-Host ""
  Write-Host "============================================================"
  Write-Host "  Paquetes listos para instalar en otra PC:"
  Write-Host "  1. Instalador (.exe): $SetupExeOut ($setupMb MB)"
  Write-Host "  2. Portable (.zip):   $PortableZipOut ($portableMb MB)"
  Write-Host "============================================================"
} finally {
  if (Test-Path $WorkDir) {
    Remove-Item -Path $WorkDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}

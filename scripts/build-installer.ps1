param(
  [string]$NodeExePath = '',
  [switch]$IncludeModel
)

$ErrorActionPreference = 'Stop'

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$DistDir = Join-Path $ProjectRoot 'dist'
$ServerDir = Join-Path $ProjectRoot 'server'
$PackageJson = Join-Path $ProjectRoot 'package.json'
$PackageLockJson = Join-Path $ProjectRoot 'package-lock.json'
$InstallerSrcDir = Join-Path $ProjectRoot 'installer'
$ReleaseDir = Join-Path $ProjectRoot 'release'
$PatchOnnxScript = Join-Path $PSScriptRoot 'patch-onnx-fallback.js'

if (-not (Test-Path $ReleaseDir)) {
  New-Item -ItemType Directory -Path $ReleaseDir -Force | Out-Null
}

Add-Type -AssemblyName System.IO.Compression.FileSystem

# Directorio temporal de trabajo
$WorkDir = Join-Path $env:TEMP ("gdia_pkg_" + [Guid]::NewGuid().ToString('N').Substring(0, 8))
$PayloadDir = Join-Path $WorkDir 'payload'
$PortableDir = Join-Path $WorkDir 'portable\Gestor_Documental_IA_Portable'
$SedWorkDir = Join-Path $WorkDir 'sed_files'

New-Item -ItemType Directory -Path $PayloadDir -Force | Out-Null
New-Item -ItemType Directory -Path $PortableDir -Force | Out-Null
New-Item -ItemType Directory -Path $SedWorkDir -Force | Out-Null

function Resolve-NodeExecutable {
  param([string]$ExplicitPath, [string]$FallbackTempDir)
  if ($ExplicitPath -and (Test-Path $ExplicitPath)) {
    return (Resolve-Path $ExplicitPath).Path
  }
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd -and (Test-Path $cmd.Source)) {
    return $cmd.Source
  }
  $existingPortable = Join-Path $ReleaseDir 'Gestor_Documental_IA_Portable.zip'
  if (Test-Path $existingPortable) {
    $zip = [System.IO.Compression.ZipFile]::OpenRead($existingPortable)
    try {
      $entry = $zip.Entries | Where-Object { $_.FullName -like '*\node.exe' -or $_.FullName -like '*/node.exe' -or $_.FullName -eq 'node.exe' } | Select-Object -First 1
      if ($entry) {
        $extractedNode = Join-Path $FallbackTempDir 'bundled_node.exe'
        [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $extractedNode, $true)
        return $extractedNode
      }
    } finally {
      $zip.Dispose()
    }
  }
  throw "No se encontró node.exe en PATH ni en release/Gestor_Documental_IA_Portable.zip. Pasa -NodeExePath o instala Node.js."
}

function Get-ProductionPackageNames {
  param([string]$RootNodeModules, [string]$NodeExe)
  $FrontendOnlyPkgs = @('react', 'react-dom', 'lucide-react', 'loose-envify', 'scheduler', 'js-tokens')
  $pkgSet = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)

  $npmCmd = Get-Command npm -ErrorAction SilentlyContinue
  if ($npmCmd) {
    $prodDeps = & $npmCmd.Source ls --omit=dev --all --parseable 2>$null
    if ($prodDeps) {
      foreach ($depPath in $prodDeps) {
        if (-not $depPath -or ($depPath -eq $ProjectRoot)) { continue }
        if (-not $depPath.StartsWith($RootNodeModules, [System.StringComparison]::OrdinalIgnoreCase)) { continue }
        $relPath = $depPath.Substring($RootNodeModules.Length).TrimStart('\', '/')
        if ($relPath -match '\\node_modules\\' -or $relPath -match '/node_modules/') { continue }
        if ($FrontendOnlyPkgs -contains $relPath) { continue }
        [void]$pkgSet.Add($relPath)
      }
    }
  }

  # Fallback determinístico leyendo package-lock.json con Node (evita límite de ConvertFrom-Json en PS 5.1)
  if ($pkgSet.Count -eq 0 -and (Test-Path $PackageLockJson) -and $NodeExe) {
    $nodeJs = "const fs=require('fs');const lock=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));const pkgs=lock.packages||{};for(const [k,v] of Object.entries(pkgs)){if(!k.startsWith('node_modules/')||v.dev)continue;const rel=k.slice('node_modules/'.length);if(rel.includes('/node_modules/'))continue;console.log(rel.replace(/\//g,'\\\\'));}"
    $lockPkgs = & $NodeExe -e $nodeJs $PackageLockJson
    foreach ($relWin in $lockPkgs) {
      $trimmed = ($relWin + '').Trim()
      if (-not $trimmed) { continue }
      if ($FrontendOnlyPkgs -contains $trimmed) { continue }
      [void]$pkgSet.Add($trimmed)
    }
  }

  return $pkgSet
}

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

  $msPng = New-Object System.IO.MemoryStream
  $bmp.Save($msPng, [System.Drawing.Imaging.ImageFormat]::Png)
  $pngBytes = $msPng.ToArray()
  $msPng.Dispose()
  $bmp.Dispose()

  $fs = [System.IO.File]::Create($OutputPath)
  $bw = New-Object System.IO.BinaryWriter($fs)
  $bw.Write([UInt16]0)
  $bw.Write([UInt16]1)
  $bw.Write([UInt16]1)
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
  $ResolvedNodeExe = Resolve-NodeExecutable -ExplicitPath $NodeExePath -FallbackTempDir $WorkDir
  Write-Host "Usando runtime Node: $ResolvedNodeExe"

  # Recompilar frontend si falta dist/index.html
  if (-not (Test-Path (Join-Path $DistDir 'index.html'))) {
    $viteBin = Join-Path $ProjectRoot 'node_modules\vite\bin\vite.js'
    if (Test-Path $viteBin) {
      Write-Host '0/5 Compilando interfaz React con Vite...'
      & $ResolvedNodeExe $viteBin build
      if ($LASTEXITCODE -ne 0) { throw 'Falló la compilación de Vite.' }
    } else {
      throw "No se encontró 'dist/index.html'. Ejecuta primero 'npm run build'."
    }
  }

  $CscExe = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
  if (-not (Test-Path $CscExe)) {
    $CscExe = 'C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe'
  }
  if (-not (Test-Path $CscExe)) {
    throw 'No se encontró el compilador .NET Framework (csc.exe) para generar los ejecutables .exe.'
  }

  Write-Host '1/5 Generando icono y preparando archivos base...'
  $IconFile = Join-Path $PayloadDir 'app.ico'
  New-AppIconFile -OutputPath $IconFile

  Copy-Item -Path $ResolvedNodeExe -Destination (Join-Path $PayloadDir 'node.exe') -Force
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

  # Compilar lanzador nativo interno Gestor_Documental_IA.exe (sin VBScript ni consola negra)
  Write-Host '1b/5 Compilando lanzador nativo Gestor_Documental_IA.exe...'
  $LauncherCs = Join-Path $InstallerSrcDir 'AppLauncher.cs'
  $InnerLauncherExe = Join-Path $PayloadDir 'Gestor_Documental_IA.exe'
  $launcherArgs = @(
    '/nologo',
    '/target:winexe',
    '/optimize+',
    "/win32icon:`"$IconFile`"",
    '/reference:System.dll',
    '/reference:System.Drawing.dll',
    '/reference:System.Windows.Forms.dll',
    "/out:`"$InnerLauncherExe`"",
    "`"$LauncherCs`""
  )
  $launcherProc = Start-Process -FilePath $CscExe -ArgumentList $launcherArgs -Wait -PassThru -NoNewWindow
  if ($launcherProc.ExitCode -ne 0 -or -not (Test-Path $InnerLauncherExe)) {
    throw "Falló la compilación del lanzador nativo (código $($launcherProc.ExitCode))."
  }

  # Incluir dependencias runtime de IA local (con onnxruntime-node + fallback WASM onnxruntime-web)
  Write-Host '1c/5 Copiando dependencias runtime de IA local (con fallback WASM universal)...'
  $PayloadNodeModules = Join-Path $PayloadDir 'node_modules'
  $RootNodeModules = Join-Path $ProjectRoot 'node_modules'
  $ProdPkgNames = Get-ProductionPackageNames -RootNodeModules $RootNodeModules -NodeExe $ResolvedNodeExe

  foreach ($relPath in $ProdPkgNames) {
    $srcPkg = Join-Path $RootNodeModules $relPath
    if (-not (Test-Path $srcPkg)) { continue }

    $destPkg = Join-Path $PayloadNodeModules $relPath
    $destParent = Split-Path -Parent $destPkg
    if (-not (Test-Path $destParent)) {
      New-Item -ItemType Directory -Path $destParent -Force | Out-Null
    }

    if ($relPath -eq 'onnxruntime-web') {
      # Copiar solo los archivos necesarios para ejecutar onnxruntime-web en Node.js (reduce ~45 MB)
      New-Item -ItemType Directory -Path (Join-Path $destPkg 'dist') -Force | Out-Null
      foreach ($f in @('package.json', 'LICENSE')) {
        $srcFile = Join-Path $srcPkg $f
        if (Test-Path $srcFile) { Copy-Item -Path $srcFile -Destination (Join-Path $destPkg $f) -Force }
      }
      $ortNodeJs = Join-Path $srcPkg 'dist\ort-web.node.js'
      if (Test-Path $ortNodeJs) {
        Copy-Item -Path $ortNodeJs -Destination (Join-Path $destPkg 'dist\ort-web.node.js') -Force
      }
    } else {
      Copy-Item -Path $srcPkg -Destination $destPkg -Recurse -Force
    }
  }

  # Conservar únicamente binarios Windows x64 en onnxruntime-node
  $OrtNapiDir = Join-Path $PayloadNodeModules 'onnxruntime-node\bin\napi-v3'
  if (Test-Path $OrtNapiDir) {
    Get-ChildItem -Path $OrtNapiDir -Directory | Where-Object { $_.Name -ne 'win32' } | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
    $WinDir = Join-Path $OrtNapiDir 'win32'
    if (Test-Path $WinDir) {
      Get-ChildItem -Path $WinDir -Directory | Where-Object { $_.Name -ne 'x64' } | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
    }
  }

  # Limpiar source maps (.map) y bundles de navegador redundantes en @xenova/transformers/dist (mantener .wasm)
  $XenovaDist = Join-Path $PayloadNodeModules '@xenova\transformers\dist'
  if (Test-Path $XenovaDist) {
    Get-ChildItem -Path $XenovaDist -File | Where-Object {
      $_.Name -like '*.map' -or
      $_.Name -like 'transformers*.js' -or
      $_.Name -like 'ort-wasm*threaded*'
    } | Remove-Item -Force -ErrorAction SilentlyContinue
  }
  Get-ChildItem -Path $PayloadNodeModules -Filter '*.map' -Recurse -File -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue

  # Aplicar parche de fallback automático a WASM dentro del payload empaquetado
  if (Test-Path $PatchOnnxScript) {
    & $ResolvedNodeExe $PatchOnnxScript $PayloadNodeModules
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo aplicar el parche de fallback WASM en el payload.' }
  }

  # Opcional: incrustar modelo semántico local para 100% offline sin descarga inicial
  if ($IncludeModel) {
    $LocalModelSrc = Join-Path $ProjectRoot '.data\models'
    if (Test-Path $LocalModelSrc) {
      Write-Host '1d/5 Incluyendo modelo semántico local offline (.data/models)...'
      Copy-Item -Path $LocalModelSrc -Destination (Join-Path $PayloadDir 'models') -Recurse -Force
    }
  }

  # Crear paquete ZIP del payload
  Write-Host '2/5 Empaquetando app_payload.zip...'
  $PayloadZip = Join-Path $SedWorkDir 'app_payload.zip'
  [System.IO.Compression.ZipFile]::CreateFromDirectory(
    $PayloadDir,
    $PayloadZip,
    [System.IO.Compression.CompressionLevel]::Optimal,
    $false
  )

  # Calcular ID único de build para caché automática del ejecutable standalone
  $hashObj = Get-FileHash -Path $PayloadZip -Algorithm SHA256
  $BuildId = $hashObj.Hash.Substring(0, 12).ToLowerInvariant()
  $BuildIdFile = Join-Path $SedWorkDir 'build_id.txt'
  [System.IO.File]::WriteAllText($BuildIdFile, $BuildId, [System.Text.UTF8Encoding]::new($false))

  # Preparar versión Portable (.zip) con lanzador nativo .exe
  Write-Host '3/5 Generando paquete Portable (.zip)...'
  Copy-Item -Path (Join-Path $PayloadDir '*') -Destination $PortableDir -Recurse -Force
  New-Item -ItemType Directory -Path (Join-Path $PortableDir 'Mis_Documentos') -Force | Out-Null
  [System.IO.File]::WriteAllText((Join-Path $PortableDir 'portable.marker'), 'portable', [System.Text.UTF8Encoding]::new($false))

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

  $PortableZipOut = Join-Path $ReleaseDir 'Gestor_Documental_IA_Portable.zip'
  if (Test-Path $PortableZipOut) { Remove-Item $PortableZipOut -Force }
  [System.IO.Compression.ZipFile]::CreateFromDirectory(
    (Split-Path -Parent $PortableDir),
    $PortableZipOut,
    [System.IO.Compression.CompressionLevel]::Optimal,
    $false
  )

  # Generar ejecutable STANDALONE de un solo archivo (doble clic sin instalar nada)
  Write-Host '4/5 Compilando ejecutable standalone de un solo archivo (Gestor_Documental_IA.exe)...'
  $PortableCs = Join-Path $InstallerSrcDir 'PortableBootstrap.cs'
  $StandaloneExeOut = Join-Path $ReleaseDir 'Gestor_Documental_IA.exe'
  if (Test-Path $StandaloneExeOut) { Remove-Item $StandaloneExeOut -Force }
  $TempStandaloneExe = Join-Path $WorkDir 'Gestor_Documental_IA.exe'
  $standaloneArgs = @(
    '/nologo',
    '/target:winexe',
    '/optimize+',
    "/win32icon:`"$IconFile`"",
    '/reference:System.dll',
    '/reference:System.Drawing.dll',
    '/reference:System.Windows.Forms.dll',
    '/reference:System.IO.Compression.dll',
    '/reference:System.IO.Compression.FileSystem.dll',
    "/resource:`"$PayloadZip`",app_payload.zip",
    "/resource:`"$BuildIdFile`",build_id.txt",
    "/out:`"$TempStandaloneExe`"",
    "`"$PortableCs`""
  )
  $standaloneProc = Start-Process -FilePath $CscExe -ArgumentList $standaloneArgs -Wait -PassThru -NoNewWindow
  if ($standaloneProc.ExitCode -ne 0 -or -not (Test-Path $TempStandaloneExe)) {
    throw "csc.exe falló compilando Gestor_Documental_IA.exe (código $($standaloneProc.ExitCode))"
  }
  Copy-Item -Path $TempStandaloneExe -Destination $StandaloneExeOut -Force

  # Generar instalador .EXE completo (puro .NET, sin requerir PowerShell ni VBScript)
  Write-Host '5/5 Compilando instalador Windows (Gestor_Documental_IA_Setup.exe)...'
  $BootstrapCs = Join-Path $InstallerSrcDir 'SetupBootstrap.cs'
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
    '/reference:System.IO.Compression.dll',
    '/reference:System.IO.Compression.FileSystem.dll',
    "/resource:`"$PayloadZip`",app_payload.zip",
    "/out:`"$TempSetupExe`"",
    "`"$BootstrapCs`""
  )
  $proc = Start-Process -FilePath $CscExe -ArgumentList $cscArgs -Wait -PassThru -NoNewWindow
  if ($proc.ExitCode -ne 0 -or -not (Test-Path $TempSetupExe)) {
    throw "csc.exe falló compilando Gestor_Documental_IA_Setup.exe (código $($proc.ExitCode))"
  }
  Copy-Item -Path $TempSetupExe -Destination $SetupExeOut -Force

  $standaloneMb = [math]::Round((Get-Item $StandaloneExeOut).Length / 1MB, 2)
  $setupMb = [math]::Round((Get-Item $SetupExeOut).Length / 1MB, 2)
  $portableMb = [math]::Round((Get-Item $PortableZipOut).Length / 1MB, 2)
  Write-Host ""
  Write-Host "=================================================================="
  Write-Host "  Ejecutables listos para cualquier laptop Windows (build $BuildId):"
  Write-Host "  1. Ejecutable directo (.exe): $StandaloneExeOut ($standaloneMb MB)"
  Write-Host "  2. Instalador completo (.exe): $SetupExeOut ($setupMb MB)"
  Write-Host "  3. Paquete Portable (.zip):    $PortableZipOut ($portableMb MB)"
  Write-Host "=================================================================="
} finally {
  if (Test-Path $WorkDir) {
    Remove-Item -Path $WorkDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}

param(
  [switch]$Silent
)

$ErrorActionPreference = 'Stop'

$AppName = 'Gestor Documental IA'
$AppDisplayName = 'Gestor Documental con Agente IA'
$AppVersion = '1.0.0'
$InstallDir = Join-Path $env:LOCALAPPDATA 'Programs\GestorDocumentalIA'
$DocumentsRoot = [Environment]::GetFolderPath('MyDocuments')
if ([string]::IsNullOrWhiteSpace($DocumentsRoot)) {
  $DocumentsRoot = Join-Path $env:USERPROFILE 'Documents'
}
$WorkspaceDir = Join-Path $DocumentsRoot 'GestorDocumentalIA'
$PayloadZip = Join-Path $PSScriptRoot 'app_payload.zip'

if (-not (Test-Path $PayloadZip)) {
  throw "No se encontró el paquete de instalación: $PayloadZip"
}

# Detener instancia previa ejecutándose desde la carpeta de instalación
try {
  $runningNodes = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue
  foreach ($proc in $runningNodes) {
    if ($proc.ExecutablePath -and $proc.ExecutablePath.StartsWith($InstallDir, [System.StringComparison]::OrdinalIgnoreCase)) {
      Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue
    }
  }
  Start-Sleep -Milliseconds 400
} catch {
  # Ignorar si WMI no está disponible
}

# Preparar carpetas destino
if (-not (Test-Path $InstallDir)) {
  New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
}
if (-not (Test-Path $WorkspaceDir)) {
  New-Item -ItemType Directory -Path $WorkspaceDir -Force | Out-Null
}

# Extraer aplicación autocontenida (node.exe, server/, dist/, package.json, app.ico, uninstall.ps1)
Add-Type -AssemblyName System.IO.Compression.FileSystem
$tempExtract = Join-Path $env:TEMP ("gdia_extract_" + [Guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Path $tempExtract -Force | Out-Null
try {
  [System.IO.Compression.ZipFile]::ExtractToDirectory($PayloadZip, $tempExtract)
  Copy-Item -Path (Join-Path $tempExtract '*') -Destination $InstallDir -Recurse -Force
} finally {
  if (Test-Path $tempExtract) {
    Remove-Item -Path $tempExtract -Recurse -Force -ErrorAction SilentlyContinue
  }
}

# Generar lanzador silencioso (.vbs) y lanzador de respaldo (.bat)
$VbsPath = Join-Path $InstallDir 'Gestor_Documental_IA.vbs'
$BatPath = Join-Path $InstallDir 'Gestor_Documental_IA.bat'

$VbsContent = @"
Set shell = CreateObject("WScript.Shell")
Set env = shell.Environment("PROCESS")
env("APP_WORKSPACE_DIR") = "$WorkspaceDir"
env("APP_AUTO_SHUTDOWN") = "1"
shell.CurrentDirectory = "$InstallDir"
shell.Run """$InstallDir\node.exe"" ""$InstallDir\server\desktop-main.js""", 0, False
"@
Set-Content -Path $VbsPath -Value $VbsContent -Encoding Unicode

$BatContent = @"
@echo off
chcp 65001 > nul
title $AppDisplayName
cd /d "$InstallDir"
set "APP_WORKSPACE_DIR=$WorkspaceDir"
set "APP_AUTO_SHUTDOWN=1"
"$InstallDir\node.exe" "$InstallDir\server\desktop-main.js"
"@
[System.IO.File]::WriteAllText($BatPath, $BatContent, [System.Text.UTF8Encoding]::new($false))

# Crear accesos directos en Escritorio y Menú Inicio
$WshShell = New-Object -ComObject WScript.Shell
$IconPath = Join-Path $InstallDir 'app.ico'
$DesktopDir = [Environment]::GetFolderPath('Desktop')
$StartMenuDir = Join-Path ([Environment]::GetFolderPath('Programs')) $AppName
if (-not (Test-Path $StartMenuDir)) {
  New-Item -ItemType Directory -Path $StartMenuDir -Force | Out-Null
}

function New-AppShortcut {
  param(
    [string]$ShortcutPath,
    [string]$TargetPath,
    [string]$Arguments,
    [string]$WorkingDirectory,
    [string]$Description,
    [string]$IconLocation
  )
  $sc = $WshShell.CreateShortcut($ShortcutPath)
  $sc.TargetPath = $TargetPath
  if ($Arguments) { $sc.Arguments = $Arguments }
  if ($WorkingDirectory) { $sc.WorkingDirectory = $WorkingDirectory }
  if ($Description) { $sc.Description = $Description }
  if ($IconLocation -and (Test-Path ($IconLocation -replace ',\d+$',''))) {
    $sc.IconLocation = $IconLocation
  }
  $sc.Save()
}

$WscriptExe = Join-Path $env:WINDIR 'System32\wscript.exe'
$UninstallPs1 = Join-Path $InstallDir 'uninstall.ps1'

New-AppShortcut `
  -ShortcutPath (Join-Path $DesktopDir "$AppName.lnk") `
  -TargetPath $WscriptExe `
  -Arguments "`"$VbsPath`"" `
  -WorkingDirectory $InstallDir `
  -Description $AppDisplayName `
  -IconLocation "$IconPath,0"

New-AppShortcut `
  -ShortcutPath (Join-Path $StartMenuDir "$AppName.lnk") `
  -TargetPath $WscriptExe `
  -Arguments "`"$VbsPath`"" `
  -WorkingDirectory $InstallDir `
  -Description $AppDisplayName `
  -IconLocation "$IconPath,0"

New-AppShortcut `
  -ShortcutPath (Join-Path $StartMenuDir 'Carpeta de Documentos.lnk') `
  -TargetPath $WorkspaceDir `
  -Arguments '' `
  -WorkingDirectory $WorkspaceDir `
  -Description 'Abrir carpeta de documentos organizados' `
  -IconLocation "$env:WINDIR\System32\shell32.dll,4"

New-AppShortcut `
  -ShortcutPath (Join-Path $StartMenuDir "Desinstalar $AppName.lnk") `
  -TargetPath 'powershell.exe' `
  -Arguments "-NoProfile -ExecutionPolicy Bypass -File `"$UninstallPs1`"" `
  -WorkingDirectory $InstallDir `
  -Description "Desinstalar $AppDisplayName" `
  -IconLocation "$env:WINDIR\System32\shell32.dll,131"

# Registrar en Aplicaciones instaladas de Windows (HKCU, sin requerir Administrador)
$RegPath = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\GestorDocumentalIA'
New-Item -Path $RegPath -Force | Out-Null
$InstalledFilesSizeKb = [int]((Get-ChildItem -Path $InstallDir -Recurse -File | Measure-Object -Property Length -Sum).Sum / 1KB)
Set-ItemProperty -Path $RegPath -Name 'DisplayName' -Value $AppDisplayName
Set-ItemProperty -Path $RegPath -Name 'DisplayVersion' -Value $AppVersion
Set-ItemProperty -Path $RegPath -Name 'Publisher' -Value 'Gestor Documental IA'
Set-ItemProperty -Path $RegPath -Name 'InstallLocation' -Value $InstallDir
Set-ItemProperty -Path $RegPath -Name 'DisplayIcon' -Value $IconPath
Set-ItemProperty -Path $RegPath -Name 'UninstallString' -Value "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$UninstallPs1`""
Set-ItemProperty -Path $RegPath -Name 'NoModify' -Value 1 -Type DWord
Set-ItemProperty -Path $RegPath -Name 'NoRepair' -Value 1 -Type DWord
Set-ItemProperty -Path $RegPath -Name 'EstimatedSize' -Value $InstalledFilesSizeKb -Type DWord

if (-not $Silent) {
  try {
    Add-Type -AssemblyName System.Windows.Forms
    $msg = "Instalación completada correctamente.`n`n" +
           "• Programa instalado en:`n  $InstallDir`n`n" +
           "• Tus carpetas y documentos se guardarán en:`n  $WorkspaceDir`n`n" +
           "Se creó el acceso directo '$AppName' en tu Escritorio y Menú Inicio.`n`n" +
           "¿Deseas abrir la aplicación ahora?"
    $result = [System.Windows.Forms.MessageBox]::Show(
      $msg,
      $AppDisplayName,
      [System.Windows.Forms.MessageBoxButtons]::YesNo,
      [System.Windows.Forms.MessageBoxIcon]::Information
    )
    if ($result -eq [System.Windows.Forms.DialogResult]::Yes) {
      Start-Process -FilePath $WscriptExe -ArgumentList "`"$VbsPath`"" -WorkingDirectory $InstallDir
    }
  } catch {
    Write-Host "Instalación completada en: $InstallDir"
  }
}

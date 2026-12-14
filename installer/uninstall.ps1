param(
  [switch]$Silent
)

$ErrorActionPreference = 'SilentlyContinue'

$AppName = 'Gestor Documental IA'
$AppDisplayName = 'Gestor Documental con Agente IA'
$InstallDir = $PSScriptRoot
$DocumentsRoot = [Environment]::GetFolderPath('MyDocuments')
if ([string]::IsNullOrWhiteSpace($DocumentsRoot)) {
  $DocumentsRoot = Join-Path $env:USERPROFILE 'Documents'
}
$WorkspaceDir = Join-Path $DocumentsRoot 'GestorDocumentalIA'

if (-not $Silent) {
  try {
    Add-Type -AssemblyName System.Windows.Forms
    $confirm = [System.Windows.Forms.MessageBox]::Show(
      "¿Deseas desinstalar $AppDisplayName de este equipo?`n`nTus documentos guardados en:`n$WorkspaceDir`nNO serán eliminados.",
      "Desinstalar $AppDisplayName",
      [System.Windows.Forms.MessageBoxButtons]::YesNo,
      [System.Windows.Forms.MessageBoxIcon]::Question
    )
    if ($confirm -ne [System.Windows.Forms.DialogResult]::Yes) {
      exit 0
    }
  } catch {
    # Continuar si no hay entorno gráfico
  }
}

# Detener procesos Node asociados a esta instalación
$runningNodes = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'"
foreach ($proc in $runningNodes) {
  if ($proc.ExecutablePath -and $proc.ExecutablePath.StartsWith($InstallDir, [System.StringComparison]::OrdinalIgnoreCase)) {
    Stop-Process -Id $proc.ProcessId -Force
  }
}
Start-Sleep -Milliseconds 400

# Eliminar accesos directos
$DesktopShortcut = Join-Path ([Environment]::GetFolderPath('Desktop')) "$AppName.lnk"
if (Test-Path $DesktopShortcut) {
  Remove-Item -Path $DesktopShortcut -Force
}

$StartMenuDir = Join-Path ([Environment]::GetFolderPath('Programs')) $AppName
if (Test-Path $StartMenuDir) {
  Remove-Item -Path $StartMenuDir -Recurse -Force
}

# Eliminar entrada de registro
$RegPath = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\GestorDocumentalIA'
if (Test-Path $RegPath) {
  Remove-Item -Path $RegPath -Recurse -Force
}

# Eliminar carpeta del programa de forma diferida para permitir cerrar este script
Start-Process -FilePath 'cmd.exe' -ArgumentList "/c ping 127.0.0.1 -n 3 > nul & rmdir /s /q `"$InstallDir`"" -WindowStyle Hidden

if (-not $Silent) {
  try {
    Add-Type -AssemblyName System.Windows.Forms
    [System.Windows.Forms.MessageBox]::Show(
      "$AppDisplayName fue desinstalado.`n`nTus documentos permanecen intactos en:`n$WorkspaceDir",
      $AppDisplayName,
      [System.Windows.Forms.MessageBoxButtons]::OK,
      [System.Windows.Forms.MessageBoxIcon]::Information
    ) | Out-Null
  } catch {
    Write-Host "Desinstalación completada."
  }
}

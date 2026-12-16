@echo off
chcp 65001 > nul
title Gestor Documental con Agente IA
cd /d "%~dp0"

echo ============================================================
echo   Iniciando Gestor Documental Personal y Academico con IA
echo   Entorno Local-First Autocontenido (React + Node Desktop)
echo ============================================================
echo.

where node >nul 2>nul
if %errorlevel%==0 (
  node server/desktop-main.js
  exit /b %errorlevel%
)

if exist "%~dp0release\Gestor_Documental_IA.exe" (
  echo Node.js no esta instalado en este equipo.
  echo Iniciando el ejecutable autocontenido Gestor_Documental_IA.exe...
  start "" "%~dp0release\Gestor_Documental_IA.exe"
  exit /b 0
)

echo [ERROR] No se encontro Node.js en este equipo ni el ejecutable en release\Gestor_Documental_IA.exe.
echo Ejecuta Gestor_Documental_IA_Setup.exe o instala Node.js 18+.
pause
exit /b 1

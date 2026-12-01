@echo off
setlocal
title Syntopica
if not exist "%~dp0start-local.ps1" (
  echo Missing start-local.ps1. Extract the complete package and try again.
  exit /b 2
)
where powershell >nul 2>nul
if errorlevel 1 (
  echo PowerShell not found. Repair Windows PowerShell, then try again.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-local.ps1" %*
endlocal & exit /b %errorlevel%

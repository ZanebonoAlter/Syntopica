@echo off
setlocal
title Syntopica
where powershell >nul 2>nul
if errorlevel 1 (
  echo PowerShell not found. Repair Windows PowerShell, then try again.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-local.ps1" %*
endlocal

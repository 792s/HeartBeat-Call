@echo off
setlocal
cd /d "%~dp0"
if "%~1"=="" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0本地识图助手.ps1"
) else (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0本地识图助手.ps1" "%~1"
)

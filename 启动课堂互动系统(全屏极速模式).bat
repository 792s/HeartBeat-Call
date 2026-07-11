@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "HTML_FILE=%~dp0index.html"
reg query "HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe" >nul 2>&1
if %errorlevel% equ 0 (
    start "" msedge.exe --app="%HTML_FILE%"
    exit
)
start "" "%HTML_FILE%"
exit

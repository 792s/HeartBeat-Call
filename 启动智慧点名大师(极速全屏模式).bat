@echo off
title 正在启动全屏互动展示...
cd /d "%~dp0"

echo =========================================================================
echo       正在以全屏沙盒模式启动
echo =========================================================================

:: 尝试使用 Edge App 模式启动以获得原生桌面应用体验
start msedge.exe --app="file:///%cd%/index.html" --allow-file-access-from-files

:: 如果启动失败，则使用系统默认浏览器打开
if %errorlevel% neq 0 (
    echo [提示] 正在使用默认浏览器打开应用...
    start "" "index.html"
)

exit

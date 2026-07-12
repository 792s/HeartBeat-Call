@echo off
chcp 65001 > nul
echo ===================================================
echo   正在自动构建并加密生成最新的单文件便携网页...
echo ===================================================
node build_single_file.js
if %errorlevel% neq 0 (
    echo.
    echo 错误：生成失败，请确认是否安装了 Node.js 环境！
    pause
    exit /b
)
echo.
echo 成功！已重新打包并加密生成最新的单文件便携版 HTML！
echo.
pause

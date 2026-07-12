@echo off
chcp 65001 > nul
echo ===================================================
echo   正在自动打包最新的单文件网页...
echo ===================================================
node build_single_file.js
if %errorlevel% neq 0 (
    echo.
    echo 错误：生成失败，请确认是否安装了 Node.js！
    pause
    exit /b
)
echo.
echo 成功！已重新打包生成最新的 Interactive-Classroom-Pro-Standalone.html 文件！
echo.
pause

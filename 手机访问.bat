@echo off
chcp 65001 >nul
title Study Hub - Phone Access
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1"
echo.
echo The server has stopped. Press any key to close.
pause >nul

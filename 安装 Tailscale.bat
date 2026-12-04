@echo off
title Tailscale Setup
if exist "C:\Program Files\Tailscale\tailscale.exe" goto login

echo ============================================
echo   Tailscale install
echo ============================================
echo.
echo A Windows UAC prompt will appear - please click YES.
echo.
pause
winget install --id Tailscale.Tailscale -e --source winget --accept-source-agreements --accept-package-agreements
if errorlevel 1 goto fail
timeout /t 3 >nul

:login
echo.
echo Opening browser for Tailscale login (GitHub sign-in is fine)...
"C:\Program Files\Tailscale\tailscale.exe" up
echo.
echo === Your PC Tailscale IP ===
"C:\Program Files\Tailscale\tailscale.exe" ip -4
echo =============================
echo.
echo On your phone: install the Tailscale app, sign in with the SAME
echo account, then open http://YOUR-IP:8080 in the phone browser.
echo Keep the "phone access" window running on the PC.
echo.
pause
exit /b

:fail
echo.
echo Install did not finish (UAC cancelled or network error).
echo Double-click this file again to retry.
echo.
pause

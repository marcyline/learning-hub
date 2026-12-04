@echo off
chcp 65001 >nul
net session >nul 2>&1
if not "%errorlevel%"=="0" (
  echo Requesting administrator rights ...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
netsh advfirewall firewall delete rule name="Study Hub 8080" >nul 2>&1
netsh advfirewall firewall add rule name="Study Hub 8080" dir=in action=allow protocol=TCP localport=8080
echo.
echo Done: inbound TCP 8080 is now allowed on this network.
pause

@echo off
title Hotel POS - Silent Printing Mode
color 0b

echo =================================================================
echo             HOTEL POS - SILENT PRINTING MODE
echo =================================================================
echo.
echo Launching POS in Isolated Silent Kiosk Printing mode...
echo (All receipts will print INSTANTLY to your default printer with ZERO POPUPS!)
echo.

set "POS_DATA=%LOCALAPPDATA%\HotelPOS\Profile"

REM 0. Prefer native Hotel POS Desktop Client (Integrated POS, Zomato & Swiggy in 1 window)
if exist "%~dp0Hotel-POS.exe" (
    start "" "%~dp0Hotel-POS.exe"
    exit
)

REM 1. Try Google Chrome 64-bit
if exist "C:\Program Files\Google\Chrome\Application\chrome.exe" (
    start "" "C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk-printing --user-data-dir="%POS_DATA%" --app=http://localhost:3000/admin/pos
    exit
)

REM 2. Try Google Chrome 32-bit
if exist "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe" (
    start "" "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe" --kiosk-printing --user-data-dir="%POS_DATA%" --app=http://localhost:3000/admin/pos
    exit
)

REM 3. Try Microsoft Edge
if exist "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" (
    start "" "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --kiosk-printing --user-data-dir="%POS_DATA%" --app=http://localhost:3000/admin/pos
    exit
)

if exist "C:\Program Files\Microsoft\Edge\Application\msedge.exe" (
    start "" "C:\Program Files\Microsoft\Edge\Application\msedge.exe" --kiosk-printing --user-data-dir="%POS_DATA%" --app=http://localhost:3000/admin/pos
    exit
)

REM Fallback
start msedge --kiosk-printing --user-data-dir="%POS_DATA%" --app=http://localhost:3000/admin/pos
exit

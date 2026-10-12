import { createZipArchive, ZipFileEntry } from './zipPackager';

export interface WindowsAppPackageOptions {
  webAppUrl: string;
  hotelName?: string;
}

export function buildWindowsAppPackage(options: WindowsAppPackageOptions): Buffer {
  const rawUrl = options.webAppUrl.trim().replace(/\/+$/, '');
  const hotelName = (options.hotelName || 'YOUR HOTEL').trim().toUpperCase();

  const configJson = JSON.stringify(
    {
      hotelName,
      webAppUrl: rawUrl,
      posUrl: `${rawUrl}/admin/pos`,
      ordersUrl: `${rawUrl}/admin/orders`,
      silentPrinting: true,
      kioskPrintingMode: true,
      generatedAt: new Date().toISOString(),
    },
    null,
    2
  );

  const launchPosBat = `@echo off
setlocal enabledelayedexpansion
title ${hotelName} - POS Billing Terminal
color 0b

echo =================================================================
echo             ${hotelName} - POS BILLING DESKTOP CLIENT
echo =================================================================
echo.
echo Launching POS Billing in Isolated Silent Kiosk Printing mode...
echo Receipts and KOT will print instantly without any print popups!
echo Web App URL: ${rawUrl}/admin/pos
echo.

set "TARGET_URL=${rawUrl}/admin/pos"
set "USER_DATA=%LOCALAPPDATA%\\HotelPOS\\Profile"

REM 1. Try Google Chrome 64-bit
if exist "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" (
    start "" "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --kiosk-printing --user-data-dir="%USER_DATA%" --app="%TARGET_URL%"
    exit /b
)

REM 2. Try Google Chrome 32-bit
if exist "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe" (
    start "" "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe" --kiosk-printing --user-data-dir="%USER_DATA%" --app="%TARGET_URL%"
    exit /b
)

REM 3. Try Microsoft Edge (Installed on every Windows 10 & 11)
if exist "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" (
    start "" "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" --kiosk-printing --user-data-dir="%USER_DATA%" --app="%TARGET_URL%"
    exit /b
)

if exist "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe" (
    start "" "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe" --kiosk-printing --user-data-dir="%USER_DATA%" --app="%TARGET_URL%"
    exit /b
)

REM Fallback
start msedge --kiosk-printing --user-data-dir="%USER_DATA%" --app="%TARGET_URL%"
exit /b
`;

  const launchOrdersBat = `@echo off
setlocal enabledelayedexpansion
title ${hotelName} - Live Kitchen Orders Queue
color 0a

echo =================================================================
echo           ${hotelName} - LIVE KITCHEN & ORDERS TERMINAL
echo =================================================================
echo.
echo Launching Live Orders in Silent Thermal Printing mode...
echo Web App URL: ${rawUrl}/admin/orders
echo.

set "TARGET_URL=${rawUrl}/admin/orders"
set "USER_DATA=%LOCALAPPDATA%\\ShifaHotelOrders\\Profile"

REM 1. Try Google Chrome
if exist "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" (
    start "" "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --kiosk-printing --user-data-dir="%USER_DATA%" --app="%TARGET_URL%"
    exit /b
)

if exist "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe" (
    start "" "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe" --kiosk-printing --user-data-dir="%USER_DATA%" --app="%TARGET_URL%"
    exit /b
)

REM 2. Try Microsoft Edge
if exist "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" (
    start "" "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" --kiosk-printing --user-data-dir="%USER_DATA%" --app="%TARGET_URL%"
    exit /b
)

if exist "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe" (
    start "" "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe" --kiosk-printing --user-data-dir="%USER_DATA%" --app="%TARGET_URL%"
    exit /b
)

REM Fallback
start msedge --kiosk-printing --user-data-dir="%USER_DATA%" --app="%TARGET_URL%"
exit /b
`;

  const launchPosVbs = `Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
currentDir = fso.GetParentFolderName(WScript.ScriptFullName)
WshShell.Run "cmd /c """ & currentDir & "\\Launch-POS-Billing.bat""", 0, False
`;

  const launchOrdersVbs = `Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
currentDir = fso.GetParentFolderName(WScript.ScriptFullName)
WshShell.Run "cmd /c """ & currentDir & "\\Launch-Kitchen-Orders.bat""", 0, False
`;

  const printerSetupBat = `@echo off
title ${hotelName} - Printer Detector & Diagnostic
color 0e
cls

echo =================================================================
echo       ${hotelName} - WINDOWS PRINTER DETECTOR & CONFIG
echo =================================================================
echo.
echo Scanning for all installed printers on this Windows machine...
echo.

powershell -NoProfile -Command "Write-Host '--- ALL DETECTED PRINTERS ---' -ForegroundColor Cyan; Get-Printer | Format-Table -Property Name, DriverName, PortName, Default; $def = (Get-Printer | Where-Object { $_.Default -eq $true }).Name; Write-Host ('[CURRENT DEFAULT PRINTER]: ' + $def) -ForegroundColor Green"

echo.
echo =================================================================
echo WHAT WOULD YOU LIKE TO DO?
echo  [1] Set a Thermal Printer as System Default
echo  [2] Print a Quick Test Ticket to Default Printer
echo  [3] Exit
echo =================================================================
echo.
set /p opt="Select an option (1, 2, or 3): "

if "%opt%"=="1" (
    echo.
    set /p pname="Type exact printer name from list above: "
    powershell -NoProfile -Command "(New-Object -ComObject WScript.Network).SetDefaultPrinter('%pname%')"
    echo.
    echo Successfully set '%pname%' as default printer!
    echo All POS receipts will now print to this thermal printer with zero popups.
    pause
    exit /b
)

if "%opt%"=="2" (
    echo.
    echo Sending test ticket...
    powershell -NoProfile -Command "$def = (Get-Printer | Where-Object { $_.Default -eq $true }).Name; Write-Host 'Printing test receipt to:' $def -ForegroundColor Cyan; '========================================\`r\`n          ${hotelName} TEST TICKET\`r\`n========================================\`r\`nPrinter: ' + $def + '\`r\`nStatus: SILENT PRINTING READY\`r\`nTimestamp: ' + (Get-Date).ToString() + '\`r\`n========================================\`r\`n\`r\`n\`r\`n' | Out-Printer"
    echo.
    echo Test ticket printed! If paper fed properly, setup is complete.
    pause
    exit /b
)

exit /b
`;

  const installShortcutsBat = `@echo off
title ${hotelName} - Desktop Shortcuts Installer
color 0b
cls

echo =================================================================
echo         ${hotelName} - INSTALL DESKTOP APP SHORTCUTS
echo =================================================================
echo.
echo Creating Desktop and Start Menu shortcuts for this POS terminal...
echo.

powershell -NoProfile -ExecutionPolicy Bypass -Command "$WshShell = New-Object -ComObject WScript.Shell; $Desktop = [Environment]::GetFolderPath('Desktop'); $AppDir = (Get-Item -Path .).FullName; $Shortcut1 = $WshShell.CreateShortcut(\\"$Desktop\\\\${hotelName} - POS Billing.lnk\\"); $Shortcut1.TargetPath = \\"wscript.exe\\"; $Shortcut1.Arguments = \\"\\\"\\\"$AppDir\\\\Launch-POS-Billing.vbs\\\"\\\"\\"; $Shortcut1.WorkingDirectory = $AppDir; $Shortcut1.Description = \\"${hotelName} POS Billing Desktop Client\\"; $Shortcut1.Save(); $Shortcut2 = $WshShell.CreateShortcut(\\"$Desktop\\\\${hotelName} - Kitchen Orders.lnk\\"); $Shortcut2.TargetPath = \\"wscript.exe\\"; $Shortcut2.Arguments = \\"\\\"\\\"$AppDir\\\\Launch-Kitchen-Orders.vbs\\\"\\\"\\"; $Shortcut2.WorkingDirectory = $AppDir; $Shortcut2.Description = \\"${hotelName} Kitchen & Live Orders\\"; $Shortcut2.Save(); Write-Host '✓ Created desktop shortcut: ${hotelName} - POS Billing' -ForegroundColor Green; Write-Host '✓ Created desktop shortcut: ${hotelName} - Kitchen Orders' -ForegroundColor Green"

echo.
echo =================================================================
echo INSTALLATION COMPLETE!
echo You can now launch POS directly from your Windows Desktop.
echo =================================================================
echo.
pause
`;

  const readmeTxt = `=================================================================
             ${hotelName} - WINDOWS POS DESKTOP CLIENT
=================================================================

This package allows any Windows PC (Windows 10, Windows 11, POS Terminal)
to run ${hotelName} POS with silent, direct thermal printing.

QUICK 3-STEP SETUP:
------------------
1. Extract this entire zip folder to your desired location 
   (e.g., C:\\${hotelName}-POS or your Desktop).

2. Double-click "Printer-Setup-And-Detector.bat" 
   - It will list all installed printers on your Windows PC.
   - Choose option [1] to set your Thermal Receipt Printer (e.g. POS-80) as default.
   - Choose option [2] to verify with a test print ticket.

3. Double-click "Install-Desktop-Shortcuts.bat"
   - This creates 2 desktop shortcuts on your Windows screen:
     * "${hotelName} - POS Billing" (For billing and settling tables)
     * "${hotelName} - Kitchen Orders" (For kitchen queue and live orders)

HOW TO LAUNCH:
--------------
- Launch POS Billing: Double-click "Launch-POS-Billing.vbs" (or the Desktop shortcut)
- Launch Kitchen Orders: Double-click "Launch-Kitchen-Orders.vbs" (or the Desktop shortcut)

CONFIGURED TARGET URL:
----------------------
${rawUrl}
(If your website domain changes in the future, edit app-config.json or re-download)

FEATURES:
---------
- 100% Silent Instant Thermal Printing (Zero print preview popups)
- Dedicated native window without browser address bars
- Works on any Windows machine with Google Chrome or Microsoft Edge
`;

  const files: ZipFileEntry[] = [
    { path: `${hotelName}-POS-Client/server-url.txt`, content: `${rawUrl}/admin` },
    { path: `${hotelName}-POS-Client/app-config.json`, content: configJson },
    { path: `${hotelName}-POS-Client/Launch-POS-Billing.bat`, content: launchPosBat },
    { path: `${hotelName}-POS-Client/Launch-Kitchen-Orders.bat`, content: launchOrdersBat },
    { path: `${hotelName}-POS-Client/Launch-POS-Billing.vbs`, content: launchPosVbs },
    { path: `${hotelName}-POS-Client/Launch-Kitchen-Orders.vbs`, content: launchOrdersVbs },
    { path: `${hotelName}-POS-Client/Printer-Setup-And-Detector.bat`, content: printerSetupBat },
    { path: `${hotelName}-POS-Client/Install-Desktop-Shortcuts.bat`, content: installShortcutsBat },
    { path: `${hotelName}-POS-Client/README.txt`, content: readmeTxt },
  ];

  return createZipArchive(files);
}

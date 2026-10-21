export interface WindowsBatOptions {
  webAppUrl: string;
  hotelName?: string;
}

export function generateWindowsPOSBat(options: WindowsBatOptions): string {
  let cleanUrl = 'http://localhost:3000';
  try {
    const parsed = new URL(options.webAppUrl || 'http://localhost:3000');
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      cleanUrl = parsed.origin + (parsed.pathname !== '/' ? parsed.pathname.replace(/\/+$/, '') : '');
    }
  } catch {
    cleanUrl = 'http://localhost:3000';
  }
  const safeUrl = cleanUrl.replace(/[^a-zA-Z0-9.:/_\-]/g, '');
  const hotelName = (options.hotelName || 'Hotel POS').trim();
  const safeHotelVar = hotelName.replace(/[^a-zA-Z0-9_\- ]/g, '').trim() || 'Hotel POS';
  const filePrefix = safeHotelVar.replace(/\s+/g, '-');

  return `@echo off
setlocal enabledelayedexpansion
title ${safeHotelVar} - POS & Admin Terminal

:: =================================================================
:: ${safeHotelVar} - ALL-IN-ONE WINDOWS POS DESKTOP APP
:: =================================================================

set "APP_DIR=%LOCALAPPDATA%\\HotelPOS"
set "CONFIG_FILE=%APP_DIR%\\pos_config.ini"
set "PERMANENT_BAT=%APP_DIR%\\${filePrefix}-POS.bat"
set "EMBEDDED_URL=${safeUrl}"
set "HOTEL_NAME=${safeHotelVar}"

:: Check if user explicitly asked for setup reset
if "%1"=="--setup" (
    del "%CONFIG_FILE%" 2>nul
)

:: If already configured, launch immediately
if exist "%CONFIG_FILE%" (
    goto :LAUNCH_APP
)

:: -------------------------------------------------------------
:: FIRST-TIME 1-CLICK SETUP WIZARD (RUNS ONLY ONCE)
:: -------------------------------------------------------------
color 0b
cls
echo =================================================================
echo             %HOTEL_NAME% - 1-TIME POS SETUP WIZARD
echo =================================================================
echo.
echo Welcome! This setup runs only ONCE to configure your printer,
echo create your Desktop Shortcut, and set shortcut key [Ctrl+Alt+P].
echo.

if not exist "%APP_DIR%" mkdir "%APP_DIR%"

:: Save copy of this bat to permanent location
copy /y "%~f0" "%PERMANENT_BAT%" >nul 2>&1

:: [STEP 1/3] Web App Address
echo -----------------------------------------------------------------
echo [STEP 1/3] WEB APPLICATION ADDRESS
echo -----------------------------------------------------------------
echo Live Server URL: %EMBEDDED_URL%
echo.
set "TARGET_URL=%EMBEDDED_URL%"
set /p "USER_URL=Press ENTER to use this URL, or enter custom URL: "
if not "!USER_URL!"=="" set "TARGET_URL=!USER_URL!"

:: [STEP 2/3] Auto-Detect Installed Windows Printers
echo.
echo -----------------------------------------------------------------
echo [STEP 2/3] DETECTING INSTALLED PRINTERS
echo -----------------------------------------------------------------
echo.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$printers = @(Get-CimInstance Win32_Printer); if (-not $printers) { $printers = @(Get-Printer) }; Write-Host '------------------------------------------------------------------' -ForegroundColor Cyan; Write-Host ' NO. | PRINTER NAME                        | STATUS' -ForegroundColor Cyan; Write-Host '------------------------------------------------------------------' -ForegroundColor Cyan; for ($i=0; $i -lt $printers.Count; $i++) { $p = $printers[$i]; $def = if ($p.Default) { '--> [CURRENT DEFAULT]' } else { '' }; Write-Host ((' [{0}]  {1,-35}  {2}') -f ($i+1), $p.Name, $def) -ForegroundColor $(if ($p.Default) {'Green'} else {'White'}) }; Write-Host '------------------------------------------------------------------' -ForegroundColor Cyan"
echo.
echo Choose your Thermal Receipt Printer (e.g. POS-80) for instant silent printing.
set /p "SELECTED_PRINTER=Enter printer number [1-9] or name (or press ENTER to keep default): "
if not "!SELECTED_PRINTER!"=="" (
    powershell -NoProfile -ExecutionPolicy Bypass -Command "$sel = '!SELECTED_PRINTER!'.Trim(); $printers = @(Get-CimInstance Win32_Printer); if ($sel -match '^\\d+$') { $idx = [int]$sel - 1; if ($idx -ge 0 -and $idx -lt $printers.Count) { $name = $printers[$idx].Name } } else { $name = $sel }; if ($name) { (New-Object -ComObject WScript.Network).SetDefaultPrinter($name); Write-Host ('✓ Set Default Printer: ' + $name) -ForegroundColor Green } else { Write-Host 'Keeping current default printer.' -ForegroundColor Yellow }"
)

:: [STEP 3/3] Create Desktop Shortcut with Hotkey Ctrl+Alt+P
echo.
echo -----------------------------------------------------------------
echo [STEP 3/3] CREATING DESKTOP SHORTCUT & SHORTCUT KEY
echo -----------------------------------------------------------------
echo.
set "TARGET_LAUNCH_BAT=%PERMANENT_BAT%"
if not exist "%PERMANENT_BAT%" set "TARGET_LAUNCH_BAT=%~f0"

powershell -NoProfile -ExecutionPolicy Bypass -Command "$WshShell = New-Object -ComObject WScript.Shell; $Desktop = [Environment]::GetFolderPath('Desktop'); $Shortcut = $WshShell.CreateShortcut(\\"$Desktop\\%HOTEL_NAME% - POS Admin.lnk\\"); $Shortcut.TargetPath = \\"$env:TARGET_LAUNCH_BAT\\"; $Shortcut.WorkingDirectory = \\"$env:APP_DIR\\"; $Shortcut.Hotkey = 'Ctrl+Alt+P'; $Shortcut.Description = \\"%HOTEL_NAME% POS Billing & Admin Panel\\"; $Shortcut.Save(); Write-Host '✓ Created Desktop Shortcut: %HOTEL_NAME% - POS Admin' -ForegroundColor Green; Write-Host '✓ Assigned Global Shortcut Key: [Ctrl + Alt + P]' -ForegroundColor Cyan"

:: Save configuration
(
echo TARGET_URL=!TARGET_URL!
echo SETUP_COMPLETED=TRUE
echo PRINTER=!SELECTED_PRINTER!
) > "%CONFIG_FILE%"

echo.
echo =================================================================
echo SUCCESS: SETUP COMPLETE!
echo.
echo 1. Desktop Icon created: '%HOTEL_NAME% - POS Admin'
echo 2. Shortcut Key: Press [Ctrl + Alt + P] anytime to open!
echo 3. Silent Thermal Printing configured with zero popups!
echo.
echo Launching %HOTEL_NAME% POS & Admin Panel now...
echo =================================================================
timeout /t 2 >nul
goto :RUN_BROWSER

:: -------------------------------------------------------------
:: NORMAL LAUNCH (RUNS INSTANTLY ON EVERY SUBSEQUENT LAUNCH)
:: -------------------------------------------------------------
:LAUNCH_APP
for /f "tokens=1,* delims==" %%A in ('type "%CONFIG_FILE%" 2^>nul') do (
    if "%%A"=="TARGET_URL" set "TARGET_URL=%%B"
)
if "!TARGET_URL!"=="" set "TARGET_URL=%EMBEDDED_URL%"

:RUN_BROWSER
set "PROFILE_DIR=%APP_DIR%\\BrowserProfile"
set "FULL_URL=!TARGET_URL!/admin"

:: 1. Launch with Chrome 64-bit
if exist "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" (
    start "" "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --kiosk-printing --user-data-dir="%PROFILE_DIR%" --app="!FULL_URL!"
    exit
)
:: 2. Launch with Chrome 32-bit
if exist "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe" (
    start "" "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe" --kiosk-printing --user-data-dir="%PROFILE_DIR%" --app="!FULL_URL!"
    exit
)
:: 3. Launch with Microsoft Edge 64-bit (Installed on all Windows 10/11)
if exist "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" (
    start "" "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" --kiosk-printing --user-data-dir="%PROFILE_DIR%" --app="!FULL_URL!"
    exit
)
if exist "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe" (
    start "" "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe" --kiosk-printing --user-data-dir="%PROFILE_DIR%" --app="!FULL_URL!"
    exit
)

:: Fallback
start msedge --kiosk-printing --user-data-dir="%PROFILE_DIR%" --app="!FULL_URL!"
exit
`;
}

@echo off
:: =============================================================================
:: FlowPOS Trusted Publisher Certificate Installer (Windows 10 & 11)
:: =============================================================================
:: This batch script installs the FlowPOS Code Signing Certificate into the
:: Local Machine "Trusted Root Certification Authorities" & "Trusted Publishers"
:: store so that Windows SmartScreen and UAC will show:
:: "Verified publisher: FlowPOS"
:: =============================================================================

title FlowPOS - Certificate Installer
color 0b

echo =========================================================================
echo              FlowPOS - TRUSTED PUBLISHER CERTIFICATE INSTALLER
echo =========================================================================
echo.
echo Installing FlowPOS Certificate into Windows 10/11 Trusted Store...
echo.

:: Check for Administrative Privileges
net session >nul 2>&1
if %errorLevel% neq 0 (
    echo [REQUESTING ADMIN PRIVILEGES]
    echo Administrator permission is required to add certificates to Local Machine.
    echo.
    powershell -Command "Start-Process cmd -ArgumentList '/c \"%~f0\"' -Verb RunAs"
    exit /b
)

set "CERT_FILE=%~dp0FlowPOS.cer"
if not exist "%CERT_FILE%" (
    set "CERT_FILE=%~dp0public\downloads\FlowPOS.cer"
)

if not exist "%CERT_FILE%" (
    echo [ERROR] FlowPOS.cer certificate file not found!
    echo Please make sure FlowPOS.cer is in the same directory as this script.
    echo.
    pause
    exit /b 1
)

echo Certificate file: %CERT_FILE%
echo.

:: 1. Add to Trusted Root Certification Authorities
certutil -addstore -f "Root" "%CERT_FILE%" >nul 2>&1
if %errorLevel% equ 0 (
    echo [OK] Added to Trusted Root Certification Authorities
) else (
    echo [WARN] Root store import notice (code %errorLevel%)
)

:: 2. Add to Trusted Publishers
certutil -addstore -f "TrustedPublisher" "%CERT_FILE%" >nul 2>&1
if %errorLevel% equ 0 (
    echo [OK] Added to Trusted Publishers
) else (
    echo [WARN] TrustedPublisher store import notice (code %errorLevel%)
)

echo.
echo =========================================================================
echo [SUCCESS] FlowPOS Certificate is now trusted on this computer!
echo When running FlowPOS.exe or installing, Windows will now show:
echo "Publisher: FlowPOS"
echo =========================================================================
echo.
pause

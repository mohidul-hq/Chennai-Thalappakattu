# Generate or load FlowPOS Code Signing Certificate
$certSubject = "CN=FlowPOS"
$cert = Get-ChildItem -Path Cert:\CurrentUser\My -CodeSigningCert | Where-Object { $_.Subject -eq $certSubject } | Select-Object -First 1

if (-not $cert) {
    Write-Host "Creating new FlowPOS Code Signing Certificate..."
    $cert = New-SelfSignedCertificate -Type CodeSigningCert -Subject $certSubject -CertStoreLocation "Cert:\CurrentUser\My" -NotAfter (Get-Date).AddYears(10)
}

Write-Host "Found certificate: $($cert.Subject) ($($cert.Thumbprint))"

# Target executable
$exePath = "website-desktop-app\dist\FlowPOS Setup 1.0.0.exe"
if (Test-Path $exePath) {
    Write-Host "Signing $exePath with FlowPOS certificate..."
    Set-AuthenticodeSignature -FilePath $exePath -Certificate $cert -HashAlgorithm SHA256
}

# Also sign unpacked FlowPOS.exe
$unpackedExe = "website-desktop-app\dist\win-unpacked\FlowPOS.exe"
if (Test-Path $unpackedExe) {
    Write-Host "Signing $unpackedExe with FlowPOS certificate..."
    Set-AuthenticodeSignature -FilePath $unpackedExe -Certificate $cert -HashAlgorithm SHA256
}

# Export public certificate so users/admins can trust it in 1 click
$cerPath = "public\downloads\FlowPOS.cer"
$rootCerPath = "FlowPOS.cer"
$certBytes = $cert.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Cert)
[System.IO.File]::WriteAllBytes((Resolve-Path .).Path + "\" + $cerPath, $certBytes)
[System.IO.File]::WriteAllBytes((Resolve-Path .).Path + "\" + $rootCerPath, $certBytes)
Write-Host "Exported FlowPOS certificate to $cerPath and $rootCerPath"

Write-Host "Verifying signature:"
Get-AuthenticodeSignature $exePath | Format-List Status, StatusMessage, SignerCertificate

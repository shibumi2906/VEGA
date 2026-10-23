$ErrorActionPreference = 'Stop'
$packageWorkspace = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
$packageLock = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'age.lock.json') -Raw | ConvertFrom-Json
$packageTools = Join-Path $packageWorkspace '.tools/age'
New-Item -ItemType Directory -Force -Path $packageTools | Out-Null
$packageArchive = Join-Path $packageTools ('age-v' + $packageLock.version + '-windows-amd64.zip')
if (-not (Test-Path -LiteralPath $packageArchive)) {
    Invoke-WebRequest -Uri $packageLock.windowsAmd64.url -OutFile $packageArchive
}
if ((Get-FileHash -LiteralPath $packageArchive -Algorithm SHA256).Hash.ToLowerInvariant() -ne $packageLock.windowsAmd64.archiveSha256) {
    throw 'SHA-256 дистрибутива age не совпадает'
}
Expand-Archive -LiteralPath $packageArchive -DestinationPath $packageTools -Force
if ((Get-FileHash -LiteralPath (Join-Path $packageTools 'age/age.exe') -Algorithm SHA256).Hash.ToLowerInvariant() -ne $packageLock.windowsAmd64.executableSha256) {
    throw 'SHA-256 age.exe не совпадает'
}
Write-Output ('Проверен age ' + $packageLock.version)

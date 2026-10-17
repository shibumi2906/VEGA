# Use the workspace's pinned pnpm without changing globally installed tools.
$ErrorActionPreference = 'Stop'
$workspaceRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$localCli = Join-Path $workspaceRoot 'node_modules\pnpm\bin\pnpm.cjs'
if (-not (Test-Path -LiteralPath $localCli)) {
    $localCli = Join-Path $workspaceRoot '.tools\pnpm\node_modules\pnpm\bin\pnpm.cjs'
}
if (-not (Test-Path -LiteralPath $localCli)) {
    throw 'Bootstrap first: npm.cmd install --prefix .tools/pnpm --no-package-lock --ignore-scripts --no-audit --no-fund pnpm@10.34.7'
}
Push-Location -LiteralPath $workspaceRoot
try {
    & node $localCli @args
    $cliExitCode = $LASTEXITCODE
} finally {
    Pop-Location
}
exit $cliExitCode

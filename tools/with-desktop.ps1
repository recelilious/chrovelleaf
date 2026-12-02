[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Program,
    [string[]]$ArgumentList = @(),
    [int]$TimeoutSeconds = 900
)

$ErrorActionPreference = 'Stop'
$gitDir = git -C $PSScriptRoot rev-parse --path-format=absolute --git-common-dir
if ($LASTEXITCODE -ne 0) { throw 'Cannot resolve the project checkout.' }
$projectRoot = Split-Path -Parent $gitDir
$mutex = [Threading.Mutex]::new($false, 'Local\Chrovelleaf.Desktop.Input')
$owns = $false
try {
    try {
        $owns = $mutex.WaitOne([TimeSpan]::FromSeconds($TimeoutSeconds))
    } catch [Threading.AbandonedMutexException] {
        $owns = $true
    }
    if (!$owns) { throw 'Timed out waiting for another Chrovelleaf desktop test.' }
    if (Test-Path -LiteralPath (Join-Path $projectRoot '.project-local/chat-map.json')) {
        & node (Join-Path $PSScriptRoot 'quota/quota.mjs') gate $projectRoot | Out-Null
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }
    & $Program @ArgumentList
    exit $LASTEXITCODE
} finally {
    if ($owns) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}

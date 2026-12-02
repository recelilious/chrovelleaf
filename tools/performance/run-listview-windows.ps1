[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Executable,
    [Parameter(Mandatory)][string]$OutputDirectory,
    [ValidateRange(1, 10)][int]$Repetitions = 3
)

$ErrorActionPreference = 'Stop'
$executablePath = (Resolve-Path -LiteralPath $Executable).Path
$outputPath = (New-Item -ItemType Directory -Path $OutputDirectory).FullName
$desktop = Join-Path $PSScriptRoot '../with-desktop.ps1'
$common = git -C $PSScriptRoot rev-parse --path-format=absolute --git-common-dir
if ($LASTEXITCODE) { throw 'Cannot identify the project checkout.' }
$root = Split-Path -Parent $common

foreach ($iteration in 1..$Repetitions) {
    foreach ($rows in @(128, 1000000)) {
        foreach ($workload in @('scroll', 'end', 'idle')) {
            if (Test-Path -LiteralPath (Join-Path $root '.project-local/chat-map.json')) {
                & node (Join-Path $root 'tools/quota/quota.mjs') gate $root | Out-Null
                if ($LASTEXITCODE) { exit $LASTEXITCODE }
            }
            $result = Join-Path $outputPath "$workload-$rows-$iteration.json"
            Write-Output "Running ListView $workload with $rows rows, repetition $iteration"
            if ($workload -eq 'idle') {
                & $executablePath listview idle $rows 10 | Set-Content -LiteralPath $result
            } else {
                $events = if ($workload -eq 'scroll') { @('180', '6') } else { @('60', '40') }
                & $desktop -Program $executablePath -ArgumentList (@('listview', $workload, "$rows") + $events) |
                    Set-Content -LiteralPath $result
            }
            if ($LASTEXITCODE) { exit $LASTEXITCODE }
            $report = Get-Content -Raw -LiteralPath $result | ConvertFrom-Json
            if ($report.rows -ne $rows -or $report.workload -ne $workload) {
                throw "Unexpected case metadata in $result"
            }
        }
    }
}

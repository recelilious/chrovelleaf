[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Executable,
    [Parameter(Mandatory)][string]$OutputDirectory,
    [ValidateRange(1, 10)][int]$Repetitions = 3,
    [switch]$RequireDxgi
)

$ErrorActionPreference = 'Stop'
$program = (Resolve-Path -LiteralPath $Executable).Path
$output = (New-Item -ItemType Directory -Path $OutputDirectory).FullName
$desktop = Join-Path $PSScriptRoot '../with-desktop.ps1'

foreach ($repetition in 1..$Repetitions) {
    foreach ($case in @('edit', 'width', 'expand', 'table-jump', 'tree-jump', 'table-idle', 'tree-idle')) {
        $idle = $case.EndsWith('-idle')
        $inputs = if ($idle) { @('10') } else { @('40', '24') }
        $reportPath = Join-Path $output "$case-$repetition.json"
        Write-Output "Running $case, repetition $repetition"
        & $desktop -Program $program -ArgumentList (@('table-tree', $case) + $inputs) |
            Set-Content -LiteralPath $reportPath
        if ($LASTEXITCODE) { exit $LASTEXITCODE }
        $report = Get-Content -Raw -LiteralPath $reportPath | ConvertFrom-Json
        if ($report.case -ne $case -or $report.geometry.protocol -ne 'Win32') {
            throw "Unexpected case or window protocol in $reportPath"
        }
        if (!$idle -and ($report.verified -ne 40 -or $report.attempted -ne 40)) {
            throw "Failed to verify all 40 actions. Inspect $reportPath"
        }
        if ($RequireDxgi -and !$idle -and $report.dxgi_desktop_duplication.status -ne 'ok') {
            throw "No action-attributed DXGI image. Inspect $reportPath"
        }
        if ($idle -and ($report.process_resources.status -ne 'ok' -or $report.elapsed_seconds -lt 9.9)) {
            throw "Idle resource sample incomplete. Inspect $reportPath"
        }
    }
}

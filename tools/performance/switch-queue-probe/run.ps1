# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Archive,
    [Parameter(Mandatory)][string]$Plan,
    [Parameter(Mandatory)][string]$Results,
    [switch]$Quiet,
    [ValidateRange(3, 900)][int]$PreflightSeconds = 120
)

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent (git rev-parse --path-format=absolute --git-common-dir)
$gate = Join-Path $project '.project-local/quota/host/quota.mjs'
$desktop = Join-Path $project 'tools/with-desktop.ps1'
$archiveRoot = (Resolve-Path -LiteralPath $Archive).Path
$planFile = (Resolve-Path -LiteralPath $Plan).Path
$output = [IO.Path]::GetFullPath($Results)
$preflight = "$output.preflight.tsv"
if ((Test-Path -LiteralPath $output) -or (Test-Path -LiteralPath $preflight)) {
    throw 'Use a fresh output path.'
}
if ($env:CHROVELLEAF_SWITCH_QUEUE_TRACE -or $env:SLINT_SLOW_ANIMATIONS) {
    throw 'Clear inherited trace and animation settings before running the selected arms.'
}
& node $gate gate $project | Out-Null
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if (!('Chrovelleaf.SwitchQueueCpu' -as [type])) {
    Add-Type -Name SwitchQueueCpu -Namespace Chrovelleaf -MemberDefinition @'
[DllImport("kernel32.dll", SetLastError = true)]
private static extern bool GetSystemTimes(out long idle, out long kernel, out long user);

public static long[] Sample() {
    if (!GetSystemTimes(out long idle, out long kernel, out long user))
        throw new System.ComponentModel.Win32Exception();
    return new long[] { idle, kernel + user };
}
'@
}

function Read-HostState([ref]$Previous) {
    $builds = @(Get-Process cargo,rustc,cl,link -ErrorAction SilentlyContinue | Group-Object ProcessName |
        Sort-Object Name | ForEach-Object { "$($_.Name)=$($_.Count)" })
    $current = [Chrovelleaf.SwitchQueueCpu]::Sample()
    $idle = $current[0] - $Previous.Value[0]
    $total = $current[1] - $Previous.Value[1]
    $Previous.Value = $current
    if ($total -le 0) { throw 'Host CPU sample is unavailable.' }
    $busy = 100.0 * (1.0 - $idle / $total)
    $rounded = $busy.ToString('0.00', [Globalization.CultureInfo]::InvariantCulture)
    "$([DateTime]::UtcNow.ToString('o'))`t$rounded`t$($builds -join ',')" | Add-Content -LiteralPath $preflight
    return $busy -le 20 -and $builds.Count -eq 0
}

"utc`twhole_host_busy_percent`tvisible_build_processes" | Set-Content -LiteralPath $preflight
$watch = [Diagnostics.Stopwatch]::StartNew()
$consecutiveQuiet = 0
$previous = [Chrovelleaf.SwitchQueueCpu]::Sample()
do {
    Start-Sleep -Milliseconds 850
    & node $gate gate $project | Out-Null
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    if (Read-HostState ([ref]$previous)) { $consecutiveQuiet++ } else { $consecutiveQuiet = 0 }
    if (!$Quiet -or $consecutiveQuiet -ge 2) { break }
} while ($watch.Elapsed.TotalSeconds -lt $PreflightSeconds)
if ($Quiet -and $consecutiveQuiet -lt 2) { exit 74 }

$shell = (Get-Process -Id $PID).Path
& $desktop -RequireQuotaGate -Program $shell -ArgumentList @(
    '-NoProfile', '-File', (Join-Path $archiveRoot 'bench/harness/run.ps1'),
    '-Plan', $planFile, '-Results', $output, '-NoAnalyze'
)
$result = $LASTEXITCODE
if ($result -ne 75) {
    $previous = [Chrovelleaf.SwitchQueueCpu]::Sample()
    Start-Sleep -Milliseconds 850
    [void](Read-HostState ([ref]$previous))
}
if ($result -ne 0) { exit $result }
& node (Join-Path $archiveRoot 'bench/harness/analyze.mjs') $output
exit $LASTEXITCODE

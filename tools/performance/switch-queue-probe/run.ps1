# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Archive,
    [Parameter(Mandatory)][string]$Plan,
    [Parameter(Mandatory)][string]$Results,
    [switch]$Quiet,
    [ValidateRange(3, 900)][int]$PreflightSeconds = 120,
    [switch]$QuietWorker
)

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent (git rev-parse --path-format=absolute --git-common-dir)
$gate = Join-Path $project '.project-local/quota/host/quota.mjs'
$desktop = Join-Path $project 'tools/with-desktop.ps1'
$archiveRoot = (Resolve-Path -LiteralPath $Archive).Path
$planFile = (Resolve-Path -LiteralPath $Plan).Path
$output = [IO.Path]::GetFullPath($Results)
$preflight = "$output.preflight.tsv"
if ((Test-Path -LiteralPath $output) -or ((Test-Path -LiteralPath $preflight) -ne [bool]$QuietWorker)) {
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

function Read-HostState([ref]$Previous, [string]$Phase) {
    $builds = @(Get-Process cargo,rustc,cl,link -ErrorAction SilentlyContinue | Group-Object ProcessName |
        Sort-Object Name | ForEach-Object { "$($_.Name)=$($_.Count)" })
    $current = [Chrovelleaf.SwitchQueueCpu]::Sample()
    $idle = $current[0] - $Previous.Value[0]
    $total = $current[1] - $Previous.Value[1]
    $Previous.Value = $current
    if ($total -le 0) { throw 'Host CPU sample is unavailable.' }
    $busy = 100.0 * (1.0 - $idle / $total)
    $rounded = $busy.ToString('0.00', [Globalization.CultureInfo]::InvariantCulture)
    "$([DateTime]::UtcNow.ToString('o'))`t$Phase`t$rounded`t$($builds -join ',')" | Add-Content -LiteralPath $preflight
    return $busy -le 20 -and $builds.Count -eq 0
}

$harness = Join-Path $archiveRoot 'bench/harness/run.ps1'
if ($QuietWorker) {
    $previous = [Chrovelleaf.SwitchQueueCpu]::Sample()
    Start-Sleep -Milliseconds 850
    if (!(Read-HostState ([ref]$previous) 'with-desktop-lock')) { exit 74 }
    & $harness -Plan $planFile -Results $output -NoAnalyze
    exit $LASTEXITCODE
}

"utc`tphase`twhole_host_busy_percent`tvisible_build_processes" | Set-Content -LiteralPath $preflight
$watch = [Diagnostics.Stopwatch]::StartNew()
$consecutiveQuiet = 0
$previous = [Chrovelleaf.SwitchQueueCpu]::Sample()
$shell = (Get-Process -Id $PID).Path
$result = 74
while ($watch.Elapsed.TotalSeconds -lt $PreflightSeconds) {
    Start-Sleep -Milliseconds 850
    & node $gate gate $project | Out-Null
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    if (Read-HostState ([ref]$previous) 'preflight') { $consecutiveQuiet++ } else { $consecutiveQuiet = 0 }
    if ($Quiet -and $consecutiveQuiet -lt 2) { continue }
    $arguments = if ($Quiet) {
        @('-NoProfile', '-File', $PSCommandPath, '-Archive', $archiveRoot, '-Plan', $planFile,
            '-Results', $output, '-QuietWorker')
    } else {
        @('-NoProfile', '-File', $harness, '-Plan', $planFile, '-Results', $output, '-NoAnalyze')
    }
    try {
        $remaining = [Math]::Max(1, [Math]::Ceiling($PreflightSeconds - $watch.Elapsed.TotalSeconds))
        & $desktop -RequireQuotaGate -TimeoutSeconds $remaining -Program $shell -ArgumentList $arguments
        $result = $LASTEXITCODE
    } catch {
        if ($_.Exception.Message -ne 'Timed out waiting for another Chrovelleaf desktop test.') { throw }
        exit 74
    }
    if (!$Quiet -or $result -ne 74 -or (Test-Path -LiteralPath $output)) { break }
    $consecutiveQuiet = 0
    $previous = [Chrovelleaf.SwitchQueueCpu]::Sample()
}
if ($result -ne 75) {
    $previous = [Chrovelleaf.SwitchQueueCpu]::Sample()
    Start-Sleep -Milliseconds 850
    [void](Read-HostState ([ref]$previous) 'after')
}
if ($result -ne 0) { exit $result }
& node (Join-Path $archiveRoot 'bench/harness/analyze.mjs') $output
exit $LASTEXITCODE

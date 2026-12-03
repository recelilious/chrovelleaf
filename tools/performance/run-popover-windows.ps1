[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$StockExecutable,
    [Parameter(Mandatory)][string]$ExtendedExecutable,
    [Parameter(Mandatory)][string]$OutputDirectory,
    [ValidateRange(1, 5)][int]$Repetitions = 3,
    [switch]$GuardedWorker
)

$ErrorActionPreference = 'Stop'
$executables = [ordered]@{
    stock = (Resolve-Path -LiteralPath $StockExecutable).Path
    extended = (Resolve-Path -LiteralPath $ExtendedExecutable).Path
}
$output = [IO.Path]::GetFullPath($OutputDirectory)
$project = Split-Path -Parent (git rev-parse --path-format=absolute --git-common-dir)
if (!$GuardedWorker) {
    $desktop = Join-Path $project 'tools/with-desktop.ps1'
    & $desktop -Program (Get-Process -Id $PID).Path -ArgumentList @(
        '-NoProfile', '-File', $PSCommandPath, '-StockExecutable', $executables.stock,
        '-ExtendedExecutable', $executables.extended, '-OutputDirectory', $output,
        '-Repetitions', $Repetitions, '-GuardedWorker'
    )
    exit $LASTEXITCODE
}

if ([Environment]::GetEnvironmentVariable('SLINT_SLOW_ANIMATIONS')) {
    throw 'Unset SLINT_SLOW_ANIMATIONS before running nominal-speed trials.'
}
. (Join-Path $project 'tools/fixture-window.ps1')
Add-Type -Name PopoverWindow -Namespace Chrovelleaf -MemberDefinition @'
[DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr window);
[DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
[DllImport("user32.dll")] private static extern bool AllowSetForegroundWindow(uint process);
[DllImport("user32.dll")] private static extern bool AttachThreadInput(uint current, uint foreground, bool attach);
[DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();

public static bool Activate(IntPtr window, uint expectedProcess) {
    uint owner;
    if (window == IntPtr.Zero || GetWindowThreadProcessId(window, out owner) == 0 || owner != expectedProcess)
        return false;
    IntPtr foreground = GetForegroundWindow();
    if (foreground == window) return true;
    uint previousProcess;
    uint previous = GetWindowThreadProcessId(foreground, out previousProcess);
    uint current = GetCurrentThreadId();
    bool attached = previous != 0 && previous != current && AttachThreadInput(current, previous, true);
    try {
        AllowSetForegroundWindow(owner);
        SetForegroundWindow(window);
        System.Threading.Thread.Sleep(60);
    } finally {
        if (attached) AttachThreadInput(current, previous, false);
    }
    return GetForegroundWindow() == window;
}
'@
New-Item -ItemType Directory -Path $output | Out-Null
$original = [Chrovelleaf.FixtureWindow]::GetForegroundWindow()

function Read-ProcessCpu {
    $snapshot = @{}
    foreach ($item in [Diagnostics.Process]::GetProcesses()) {
        try {
            $snapshot[$item.Id] = @{
                name = $item.ProcessName
                start = $item.StartTime.Ticks
                cpu = $item.TotalProcessorTime.TotalSeconds
            }
        } catch {
            continue
        } finally {
            $item.Dispose()
        }
    }
    return $snapshot
}

function Invoke-PopoverTrial([string]$Runtime, [string]$Profile, [int]$Trial) {
    $base = Join-Path $output "$Runtime-$Profile-$Trial"
    $startInfo = [Diagnostics.ProcessStartInfo]::new($executables[$Runtime])
    $startInfo.UseShellExecute = $false
    $startInfo.CreateNoWindow = $true
    $startInfo.RedirectStandardOutput = $true
    $startInfo.RedirectStandardError = $true
    'popover', $Runtime, $Profile | ForEach-Object { $startInfo.ArgumentList.Add($_) }
    $before = Read-ProcessCpu
    $started = [DateTime]::UtcNow
    $elapsed = [Diagnostics.Stopwatch]::StartNew()
    $process = [Diagnostics.Process]::Start($startInfo)
    try {
        $stdout = $process.StandardOutput.ReadToEndAsync()
        $stderr = $process.StandardError.ReadToEndAsync()
        $foreground = $false
        $foundWindow = $false
        $window = [IntPtr]::Zero
        while (!$process.HasExited -and !$foreground -and $elapsed.ElapsedMilliseconds -lt 1800) {
            $process.Refresh()
            $window = $process.MainWindowHandle
            if ($window -ne [IntPtr]::Zero) {
                $foundWindow = $true
                $foreground = [Chrovelleaf.PopoverWindow]::Activate($window, $process.Id)
            }
            if (!$foreground) { Start-Sleep -Milliseconds 40 }
        }
        $timeout = !$process.WaitForExit(15000)
        if ($timeout) {
            $process.Kill()
            $process.WaitForExit()
        }
        $stdout.GetAwaiter().GetResult() | Set-Content -LiteralPath "$base.json"
        $stderr.GetAwaiter().GetResult() | Set-Content -LiteralPath "$base.stderr"
        $after = Read-ProcessCpu
        $competitors = foreach ($id in $after.Keys) {
            $end = $after[$id]
            if ($id -ne $process.Id -and $before.ContainsKey($id) -and $end.start -eq $before[$id].start) {
                $cpu = $end.cpu - $before[$id].cpu
                if ($cpu -gt 0) { [pscustomobject]@{ name = $end.name; cpu_seconds = $cpu } }
            }
        }
        [ordered]@{
            started_utc = $started.ToString('o')
            elapsed_seconds = $elapsed.Elapsed.TotalSeconds
            cpu_scope = 'Process CPU deltas for other processes visible in both boundary snapshots'
            competitor_cpu_seconds = ($competitors | Measure-Object cpu_seconds -Sum).Sum
            busiest = @($competitors | Sort-Object cpu_seconds -Descending | Select-Object -First 8)
            found_fixture_window = $foundWindow
            fixture_window = $window.ToInt64()
            foreground_during_startup = $foreground
            timed_out = $timeout
            exit_code = $process.ExitCode
        } | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath "$base.host.json"
        if ($timeout -or $process.ExitCode -ne 0) { return $false }
        try { $report = Get-Content -LiteralPath "$base.json" -Raw | ConvertFrom-Json }
        catch { return $false }
        return $report.runtime -eq $Runtime -and $report.reduced_motion -eq ($Profile -eq 'reduced') -and $report.verification.accepted
    } finally {
        $process.Dispose()
    }
}

$failed = 0
try {
    foreach ($repetition in 1..$Repetitions) {
        foreach ($runtime in $executables.Keys) {
            foreach ($profile in @('nominal', 'reduced')) {
                & node (Join-Path $project 'tools/quota/quota.mjs') gate $project | Out-Null
                if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
                $accepted = Invoke-PopoverTrial $runtime $profile $repetition
                Write-Output "$runtime $profile $repetition accepted=$accepted"
                if (!$accepted) { $failed++ }
            }
        }
    }
} finally {
    if ($original -ne [IntPtr]::Zero -and [Chrovelleaf.FixtureWindow]::GetForegroundWindow() -ne $original) {
        [void][Chrovelleaf.FixtureWindow]::SetForegroundWindow($original)
    }
}
exit ([int]($failed -ne 0))

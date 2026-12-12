# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$BuildDirectory,
    [Parameter(Mandatory)][string]$OutputDirectory,
    [ValidateRange(1, 6)][int]$Repetitions = 3,
    [switch]$GuardedWorker,
    [ValidateSet(144, 165)][int]$Refresh,
    [ValidateRange(1, 6)][int]$Repeat
)

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent (git rev-parse --path-format=absolute --git-common-dir)
$build = (Resolve-Path -LiteralPath $BuildDirectory).Path
$output = [IO.Path]::GetFullPath($OutputDirectory)
if (!$GuardedWorker) {
    New-Item -ItemType Directory -Path $output | Out-Null
    Copy-Item -LiteralPath (Join-Path $build 'build.json') -Destination $output
    $failures = 0
    foreach ($index in 1..$Repetitions) {
        $outputs = if ($index % 2 -eq 1) { 165, 144 } else { 144, 165 }
        foreach ($rate in $outputs) {
            & node (Join-Path $project 'tools/quota/quota.mjs') gate $project | Out-Null
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
            & (Join-Path $project 'tools/with-desktop.ps1') -Program (Get-Process -Id $PID).Path -ArgumentList @(
                '-NoProfile', '-File', $PSCommandPath, '-BuildDirectory', $build, '-OutputDirectory', $output,
                '-GuardedWorker', '-Refresh', $rate, '-Repeat', $index
            )
            if ($LASTEXITCODE -eq 75) { exit 75 }
            if ($LASTEXITCODE -ne 0) { $failures++ }
        }
    }
    if (!$failures) {
        & node (Join-Path $PSScriptRoot 'replay-mixed-windows.mjs') $output $Repetitions |
            Set-Content -Encoding utf8 -LiteralPath (Join-Path $output 'comparison.json')
        exit $LASTEXITCODE
    }
    exit ([int]($failures -gt 0))
}

if (!$Refresh -or !$Repeat) { throw 'The guarded worker needs a refresh and repetition.' }
. (Join-Path $project 'tools/fixture-window.ps1')
$identity = Get-Content -LiteralPath (Join-Path $output 'build.json') -Raw | ConvertFrom-Json
if ($identity.executable -ne 'chrovelleaf-performance.exe') { throw 'Unexpected executable in the release build receipt.' }
$exe = Join-Path $build $identity.executable
$hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $exe).Hash.ToLowerInvariant()
if ($hash -ne $identity.executable_sha256) { throw 'Executable digest differs from the archived build receipt.' }
$case = Join-Path $output "$Refresh-$Repeat"
New-Item -ItemType Directory -Path $case | Out-Null
$original = [Chrovelleaf.FixtureWindow]::GetForegroundWindow()
$before = [Chrovelleaf.FixtureWindow+Point]::new()
$cursorAvailable = [Chrovelleaf.FixtureWindow]::GetCursorPos([ref]$before)
$compilerNames = @('cargo', 'rustc', 'cl', 'link')
$buildsBefore = @(Get-Process -Name $compilerNames -ErrorAction SilentlyContinue | Group-Object ProcessName |
    Sort-Object Name | Select-Object Name, Count)
$start = [DateTime]::UtcNow
$exitCode = -1
$timeout = $false
try {
    $info = [Diagnostics.ProcessStartInfo]::new($exe)
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.ArgumentList.Add('mixed')
    $info.ArgumentList.Add([string]$Refresh)
    $process = [Diagnostics.Process]::Start($info)
    try {
        $stdout = $process.StandardOutput.ReadToEndAsync()
        $stderr = $process.StandardError.ReadToEndAsync()
        $timeout = !$process.WaitForExit(21000)
        if ($timeout) {
            $process.Kill()
            $process.WaitForExit()
        }
        $stdout.GetAwaiter().GetResult() | Set-Content -Encoding utf8 -LiteralPath (Join-Path $case 'app.json')
        $stderr.GetAwaiter().GetResult() | Set-Content -Encoding utf8 -LiteralPath (Join-Path $case 'stderr.txt')
        $exitCode = $process.ExitCode
    } finally {
        $process.Dispose()
    }
} finally {
    if ($original -ne [IntPtr]::Zero -and [Chrovelleaf.FixtureWindow]::GetForegroundWindow() -ne $original) {
        [void][Chrovelleaf.FixtureWindow]::SetForegroundWindow($original)
        Start-Sleep -Milliseconds 80
    }
    $after = [Chrovelleaf.FixtureWindow+Point]::new()
    $readAfter = [Chrovelleaf.FixtureWindow]::GetCursorPos([ref]$after)
    $buildsAfter = @(Get-Process -Name $compilerNames -ErrorAction SilentlyContinue | Group-Object ProcessName |
        Sort-Object Name | Select-Object Name, Count)
    [ordered]@{
        refresh = $Refresh
        repeat = $Repeat
        archive_sha256 = $identity.archive_sha256
        executable_sha256 = $hash
        started_utc = $start.ToString('o')
        ended_utc = [DateTime]::UtcNow.ToString('o')
        timeout = $timeout
        exit_code = $exitCode
        build_processes_before = $buildsBefore
        build_processes_after = $buildsAfter
        previous_foreground_restored = ($original -eq [Chrovelleaf.FixtureWindow]::GetForegroundWindow())
        pointer_unchanged = ($cursorAvailable -and $readAfter -and $before.X -eq $after.X -and $before.Y -eq $after.Y)
    } | ConvertTo-Json | Set-Content -Encoding utf8 -LiteralPath (Join-Path $case 'driver.json')
}
Write-Output "$Refresh Hz repeat $Repeat exit=$exitCode timeout=$timeout"
exit ([int]($timeout -or $exitCode -ne 0))

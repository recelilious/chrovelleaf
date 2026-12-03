[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Executable,
    [Parameter(Mandatory)][string]$Output
)

$ErrorActionPreference = 'Stop'
$exe = (Resolve-Path -LiteralPath $Executable).Path
$null = New-Item -ItemType Directory -Path $Output -Force
$directory = (Resolve-Path -LiteralPath $Output).Path

function Read-HostLoad {
    (Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor -Filter "Name = '_Total'").PercentProcessorTime
}

$results = foreach ($space in 'rgb', 'hsl', 'hsb') {
    $before = Read-HostLoad
    $process = [Diagnostics.Process]::new()
    $process.StartInfo.FileName = $exe
    $process.StartInfo.UseShellExecute = $false
    $process.StartInfo.CreateNoWindow = $true
    $process.StartInfo.Environment['SLINT_BACKEND'] = 'winit-software'
    $process.StartInfo.Environment['SLINT_SCALE_FACTOR'] = '1'
    foreach ($argument in @('--area-gradient-bench', $directory, $space)) {
        $process.StartInfo.ArgumentList.Add($argument)
    }
    try {
        if (!$process.Start()) { throw "Could not launch the $space benchmark" }
        $peak = 0
        do {
            $process.Refresh()
            try { $peak = [Math]::Max($peak, $process.PeakWorkingSet64) }
            catch [InvalidOperationException] { if (!$process.HasExited) { throw } }
        } until ($process.WaitForExit(25))
        if ($process.ExitCode) { throw "$space benchmark exited with code $($process.ExitCode)" }
        [ordered]@{
            space = $space
            hostCpuPercentStart = [int]$before
            hostCpuPercentEnd = [int](Read-HostLoad)
            peakWorkingSetBytes = $peak
        }
    } finally {
        $process.Dispose()
    }
}

$cpu = (Get-CimInstance Win32_Processor).Name
[ordered]@{hostCpu = $cpu; processes = @($results)} | ConvertTo-Json -Depth 4 |
    Set-Content -LiteralPath (Join-Path $directory 'bench-host.json') -Encoding utf8
